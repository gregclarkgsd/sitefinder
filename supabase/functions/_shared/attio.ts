export const ATTIO_API = 'https://api.attio.com/v2';

export type AttioAttribute = {
  api_slug: string;
  title: string;
  type: string;
  is_writable: boolean;
  is_unique?: boolean;
  is_multiselect: boolean;
  is_archived: boolean;
  id?: { attribute_id?: string };
  config?: Record<string, unknown>;
};

export type AttioRecord = {
  id: { record_id: string };
  web_url?: string | null;
  values?: Record<string, unknown>;
};

type RequestOptions = {
  method?: string;
  body?: unknown;
};

function confirmedRecord(record: AttioRecord, expectedId?: string) {
  const id = record?.id?.record_id;
  if (typeof id !== 'string' || !id.trim() || (expectedId && id !== expectedId))
    throw new Error('Unconfirmed Attio record. Reconcile before retrying.');
  return record;
}

function currentValues(values: unknown): Record<string, unknown>[] {
  if (!Array.isArray(values)) throw new Error('Attio evidence unavailable.');
  return values.filter(value => {
    if (value?.active_until === null) return true;
    if (typeof value?.active_until === 'string' && Date.parse(value.active_until) <= Date.now())
      return false;
    throw new Error('Attio evidence has uncertain dates.');
  });
}

// A search hit or cached link is not evidence of a current employer.
// Never replace an existing person's name or company from a site listing.
export function verifyPersonMatch(
  person: AttioRecord, email: string, companyId: string | null, mappedId?: string | null,
) {
  confirmedRecord(person, mappedId ?? undefined);
  const addresses = currentValues(person.values?.email_addresses);
  if (!addresses.some(item => typeof item.email_address === 'string' &&
      item.email_address.toLowerCase() === email))
    throw new Error('Attio person does not have the confirmed email. Review before linking.');
  const employers = currentValues(person.values?.company);
  if (!companyId || employers.length !== 1 || employers[0].target_object !== 'companies' ||
      employers[0].target_record_id !== companyId)
    throw new Error('Attio employer missing or conflicting. Review before linking.');
  return person;
}

export class AttioError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, message: string, body: unknown) {
    super(message);
    this.name = 'AttioError';
    this.status = status;
    this.body = body;
  }
}

export class AttioClient {
  token: string;
  selectOptionCache = new Map<string, Array<{ title: string }>>();

  constructor(token: string) {
    this.token = token;
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    let lastError: unknown;
    // A timeout or gateway error can occur after a write has succeeded.
    // Retry only reads, including Attio's POST-based record lookup.
    const read = !options.method || options.method === 'GET' ||
      (options.method === 'POST' && path.endsWith('/records/query'));
    const attempts = read ? 4 : 1;
    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        const response = await fetch(`${ATTIO_API}${path}`, {
          method: options.method || 'GET',
          redirect: 'error',
          headers: {
            Authorization: `Bearer ${this.token}`,
            'Content-Type': 'application/json',
          },
          body: options.body === undefined ? undefined : JSON.stringify(options.body),
          signal: AbortSignal.timeout(25_000),
        });
        const body = await response.json().catch(() => ({}));
        if (response.ok) return body as T;

        const message = String(
          (body as { message?: string })?.message || `Attio returned ${response.status}`,
        ).slice(0, 1000);
        const error = new AttioError(response.status, message, body);
        if (response.status !== 429 && response.status < 500) throw error;
        lastError = error;
      } catch (error) {
        if (error instanceof AttioError && error.status < 500 && error.status !== 429) throw error;
        lastError = error;
      }
      if (attempt + 1 < attempts) await new Promise(resolve => setTimeout(resolve, 350 * (attempt + 1)));
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  async listObjects() {
    const body = await this.request<{ data: Array<{
      api_slug: string;
      singular_noun: string;
      plural_noun: string;
    }> }>('/objects');
    return body.data;
  }

  async listAttributes(object: string) {
    const body = await this.request<{ data: AttioAttribute[] }>(
      `/objects/${encodeURIComponent(object)}/attributes?limit=500`,
    );
    return body.data.filter(attribute => !attribute.is_archived);
  }

  async uniqueRecord(object: string, filter: Record<string, unknown>) {
    const body = await this.request<{ data: AttioRecord[] }>(
      `/objects/${encodeURIComponent(object)}/records/query`,
      { method: 'POST', body: { filter, limit: 2 } },
    );
    if (!Array.isArray(body?.data) || body.data.length > 1)
      throw new Error('Incomplete or ambiguous Attio match. Review before syncing.');
    return body.data.length ? confirmedRecord(body.data[0]) : null;
  }

  async existingPerson(email: string, companyId: string | null, mappedId?: string | null) {
    const person = email
      ? await this.uniqueRecord('people', {email_addresses:{email_address:{$eq:email}}})
      : null;
    if (person) return verifyPersonMatch(person, email, companyId, mappedId);
    if (mappedId) throw new Error('Saved person link no longer matches the email.');
    return null;
  }

  async existingCompany(key: 'name' | 'domain', value: string, mappedId?: string | null) {
    const record = await this.uniqueRecord('companies', key === 'name'
      ? { name: value } : { domains: { domain: { $eq: value } } });
    if (mappedId && mappedId !== record?.id.record_id)
      throw new Error('Saved company link no longer matches. Review before syncing.');
    if (!record) return null;
    const normalise = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
    const evidence = currentValues(record.values?.[key === 'name' ? 'name' : 'domains']);
    const field = key === 'name' ? 'value' : 'domain';
    if ((key === 'name' && evidence.length !== 1) || !evidence.some(item =>
      typeof item[field] === 'string' && normalise(item[field]) === normalise(value)))
      throw new Error('Attio company does not match the current ' + key + '.');
    return record;
  }

  async projectRecordId(
    object: string, attribute: Pick<AttioAttribute, 'type' | 'api_slug'>,
    number: string, mapped?: string | null,
  ) {
    const numeric = attribute.type === 'number';
    if (!/^\d+$/.test(number) || (!numeric && attribute.type !== 'text') ||
        (numeric && (!Number.isSafeInteger(Number(number)) || String(Number(number)) !== number)))
      throw new Error('Cannot match this CCS ID safely.');
    const aliases = numeric ? [Number(number)] : [number, 'site' + number];
    let matched = null;
    for (const value of aliases) {
      const record = await this.uniqueRecord(object, { [attribute.api_slug]: value });
      if (!record) continue;
      if (matched && matched !== record.id.record_id)
        throw new Error('Conflicting Attio projects for this CCS ID.');
      matched = record.id.record_id;
    }
    if (mapped && mapped !== matched)
      throw new Error('Saved project link no longer matches the CCS ID. Review before syncing.');
    return matched;
  }

  async createRecord(object: string, values: Record<string, unknown>) {
    const body = await this.request<{ data: AttioRecord }>(
      `/objects/${encodeURIComponent(object)}/records`,
      { method: 'POST', body: { data: { values } } },
    );
    return confirmedRecord(body?.data);
  }

  async updateRecord(object: string, recordId: string, values: Record<string, unknown>) {
    const body = await this.request<{ data: AttioRecord }>(
      `/objects/${encodeURIComponent(object)}/records/${encodeURIComponent(recordId)}`,
      { method: 'PATCH', body: { data: { values } } },
    );
    return confirmedRecord(body?.data, recordId);
  }

  async replaceRecordValues(object: string, recordId: string, values: Record<string, unknown>) {
    const body = await this.request<{ data: AttioRecord }>(
      `/objects/${encodeURIComponent(object)}/records/${encodeURIComponent(recordId)}`,
      { method: 'PUT', body: { data: { values } } },
    );
    return confirmedRecord(body?.data, recordId);
  }

  async createAttribute(
    object: string,
    definition: {
      title: string;
      api_slug: string;
      type: string;
      description: string;
      is_unique?: boolean;
      is_multiselect?: boolean;
      config?: Record<string, unknown>;
      relationship?: Record<string, unknown>;
    },
  ) {
    const body = await this.request<{ data: AttioAttribute }>(
      `/objects/${encodeURIComponent(object)}/attributes`,
      {
        method: 'POST',
        body: {
          data: {
            ...definition,
            is_required: false,
            is_unique: definition.is_unique ?? false,
            is_multiselect: definition.is_multiselect ?? false,
            config: definition.config || {},
          },
        },
      },
    );
    return body.data;
  }

  async listStatuses(object: string, attribute: string) {
    const body = await this.request<{ data: Array<{ title: string }> }>(
      `/objects/${encodeURIComponent(object)}/attributes/${encodeURIComponent(attribute)}/statuses?limit=500`,
    );
    return body.data;
  }

  async createStatus(object: string, attribute: string, title: string) {
    const body = await this.request<{ data: { title: string } }>(
      `/objects/${encodeURIComponent(object)}/attributes/${encodeURIComponent(attribute)}/statuses`,
      {
        method: 'POST',
        body: { data: { title, celebration_enabled: false } },
      },
    );
    return body.data;
  }

  async listSelectOptions(object: string, attribute: string) {
    const cacheKey = `${object}:${attribute}`;
    const cached = this.selectOptionCache.get(cacheKey);
    if (cached) return cached;
    const body = await this.request<{ data: Array<{ title: string }> }>(
      `/objects/${encodeURIComponent(object)}/attributes/${encodeURIComponent(attribute)}/options?limit=500`,
    );
    this.selectOptionCache.set(cacheKey, body.data);
    return body.data;
  }

  async createSelectOption(object: string, attribute: string, title: string) {
    const body = await this.request<{ data: { title: string } }>(
      `/objects/${encodeURIComponent(object)}/attributes/${encodeURIComponent(attribute)}/options`,
      {
        method: 'POST',
        body: { data: { title } },
      },
    );
    const cacheKey = `${object}:${attribute}`;
    this.selectOptionCache.set(cacheKey, [
      ...(this.selectOptionCache.get(cacheKey) || []),
      body.data,
    ]);
    return body.data;
  }
}

export function findAttribute(attributes: AttioAttribute[], aliases: string[]) {
  const normalisedAliases = aliases.map(normaliseSlug);
  return attributes.find(attribute => {
    const candidates = [attribute.api_slug, attribute.title].map(normaliseSlug);
    return candidates.some(candidate => normalisedAliases.includes(candidate));
  });
}

export function normaliseSlug(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

export function recordReference(object: string, recordId: string) {
  return [{ target_object: object, target_record_id: recordId }];
}

export function optionalValues(values: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(values).filter(([, value]) => {
      if (value === null || value === undefined || value === '') return false;
      return !Array.isArray(value) || value.length > 0;
    }),
  );
}

export function errorMessage(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).slice(0, 1000);
}

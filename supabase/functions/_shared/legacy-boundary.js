// Only for server-verified auth.getUser() results in single-company mode.
// Never authorise from client-editable metadata or a pending email change.
export function legacyOperator(user) {
  if (typeof user?.id !== 'string' || !user.id.trim() ||
      user.is_anonymous !== false ||
      user.deleted_at != null ||
      (user.banned_until != null && !(Date.parse(user.banned_until) <= Date.now())) ||
      typeof user.email_confirmed_at !== 'string' || !Number.isFinite(Date.parse(user.email_confirmed_at)) ||
      typeof user.email !== 'string' || !/^[^@\s]+@gsdecorating\.com$/i.test(user.email)) {
    return null;
  }
  return { id: user.id, email: user.email.toLowerCase() };
}

// Anything that dereferences a global credential requires an explicit
// single-company deployment. This applies to cron, webhooks and OAuth too.
export function legacyBoundary(request, mode) {
  if (mode === 'legacy' && !request.headers.has('X-SiteFinder-Workspace')) return null;
  return Response.json(
    {error: 'Legacy integration unavailable'},
    {status: 503, headers: {'Cache-Control':'no-store'}},
  );
}

// Anything that dereferences a global credential requires an explicit
// single-company deployment. This applies to cron, webhooks and OAuth too.
export function legacyBoundary(request, mode) {
  if (mode === 'legacy' && !request.headers.has('X-SiteFinder-Workspace')) return null;
  return Response.json(
    {error: 'Legacy integration unavailable'},
    {status: 503, headers: {'Cache-Control':'no-store'}},
  );
}

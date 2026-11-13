// One-shot pages are merged into the main history query by the caller.
export function olderPageOptions(key, before, queryFn) {
  return { queryKey: [...key, 'before', before], queryFn, staleTime: 30000, gcTime: 0 };
}

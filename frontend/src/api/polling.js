const successes = new WeakMap();

function pollInterval(query, normalInterval) {
  const { error, errorUpdateCount, dataUpdateCount } = query.state;
  let checkpoint = successes.get(query);
  if (!checkpoint || checkpoint.dataUpdateCount !== dataUpdateCount) {
    checkpoint = { dataUpdateCount, errorBase: errorUpdateCount - (error ? 1 : 0) };
    successes.set(query, checkpoint);
  }
  const status = error?.status;
  if (status >= 400 && status < 500 && ![408, 429].includes(status)) return false;
  const consecutive = errorUpdateCount - checkpoint.errorBase;
  return error ? Math.min(30000, normalInterval * 2 ** Math.min(consecutive, 3)) : normalInterval;
}

export const chatListPollInterval = query => pollInterval(query, 6000);
export const historyPollInterval = query => query.state.data?.accessDenied ? false : pollInterval(query, 5000);

/** Everything unpredictable the worker depends on, so that tests can control it. */
export const surroundings = {
  now: (): number => Date.now(),
  random: (): number => Math.random(),
  token: (): string => crypto.randomUUID(),
};

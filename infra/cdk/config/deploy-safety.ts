/**
 * Hot deploys (T-205, ADR 0079): the thresholds behind automatic rollback and graceful drains. Named here so a
 * change is one reviewed line, with its reasoning beside it.
 */

/** Each alarm reads one-minute periods, so a release that starts failing is caught within minutes. */
export const ALARM_PERIOD_SECONDS = 60;
/** Two bad minutes out of the last three: one bad minute (a cold start, one stuck request) is not a rollback. */
export const ALARM_EVALUATION_PERIODS = 3;
export const ALARM_DATAPOINTS_TO_ALARM = 2;

/**
 * Target 5xx rate, in percent of requests, per target group. Above 2%: a healthy Pactlab answers almost every
 * request without a server error, so 1 in 50 failing is a release that is broken, not noise.
 */
export const ERROR_RATE_PERCENT = 2;

/**
 * Below this many requests in a minute a rate means nothing (one 5xx out of three requests is 33%), so the alarm
 * reads 0. Live is quiet at night; the floor keeps one unlucky request from rolling a release back.
 */
export const MIN_REQUESTS_PER_MINUTE = 10;

/**
 * p95 target response time, in seconds. The web renders pages from several API calls; the API also answers
 * slow requests by design (AI answers, imports, report generation run seconds). The thresholds are set above
 * those, so the alarm fires when a release makes everything slow, not when one person asks a long question.
 */
export const P95_LATENCY_SECONDS = { web: 3, api: 5 } as const;

/**
 * Draining (careful rollout): how long the load balancer lets in-flight requests finish on a task it has
 * stopped sending new requests to, and how long ECS then waits after SIGTERM before SIGKILL. 60 seconds
 * covers an upload of the largest accepted file and a long AI answer; Fargate allows at most 120.
 */
export const CAREFUL_DRAIN_SECONDS = 60;
/** The worker serves no traffic: it gets Fargate's maximum to finish its current job, then BullMQ re-queues it. */
export const WORKER_STOP_TIMEOUT_SECONDS = 120;

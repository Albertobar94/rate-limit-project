export interface RateLimitErrorResponse {
  readonly statusCode: 429;
  readonly message: string;
  readonly retryAfter: number;
}

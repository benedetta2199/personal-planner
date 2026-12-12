/** Errore delle API della finanza ancora sul server (quotazioni, buste paga), con codice e stato HTTP. */
export class FinanceApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status?: number,
  ) {
    super(message)
  }
}

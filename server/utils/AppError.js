export default class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR', meta = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    if (meta && typeof meta === 'object') {
      this.errorCategory = meta.errorCategory || null;
      this.meta = meta;
    } else {
      this.errorCategory = null;
      this.meta = null;
    }
  }
}

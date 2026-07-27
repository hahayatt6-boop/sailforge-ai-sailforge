export class AppError extends Error {
  constructor(message, { status = 500, code = 'app_error', cause } = {}) {
    super(message, { cause });
    this.name = this.constructor.name;
    this.status = status;
    this.code = code;
  }
}

export class ValidationError extends AppError {
  constructor(message, options = {}) {
    super(message, { status: 400, code: 'validation_error', ...options });
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Record not found', options = {}) {
    super(message, { status: 404, code: 'not_found', ...options });
  }
}

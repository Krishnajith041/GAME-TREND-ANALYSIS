"use strict";

const { redactSecrets } = require("../utils/httpClient");

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function asyncHandler(fn) {
  return function (req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function errorHandler(err, req, res, next) {
  void next;
  const status = Number(err.status) >= 400 && Number(err.status) < 600 ? Number(err.status) : 500;
  const safeMessage = redactSecrets(err.message || "Internal server error");

  if (status >= 500) {
    console.error(`[Server Error ${status}] ${req.method} ${req.originalUrl}:`, safeMessage);
  }

  res.status(status).json({
    error: status >= 500 && process.env.NODE_ENV === "production"
      ? "An unexpected server error occurred."
      : safeMessage
  });
}

module.exports = { HttpError, asyncHandler, errorHandler };

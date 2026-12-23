// An error whose message is safe to show the person. The route wrapper (src/server/http/route.js) turns it into a JSON
// response with its status; `extra` is merged into that body (e.g. { field: 'name' } so a form can mark the field).
export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
    this.userFacing = true;
  }
}

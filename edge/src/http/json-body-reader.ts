import { PayloadTooLargeError, ValidationError } from '../core/errors.js';

/** Reads a request body as JSON with a size limit. */
export class JsonBodyReader {
  /** Default limit: 64 KiB, far above the largest valid submission. */
  static readonly DEFAULT_MAX_BYTES = 64 * 1024;

  constructor(private readonly maxBytes: number = JsonBodyReader.DEFAULT_MAX_BYTES) {}

  /**
   * @throws PayloadTooLargeError when the body is over the limit.
   * @throws ValidationError when it is not JSON.
   */
  async read(request: Request): Promise<unknown> {
    const declared = Number(request.headers.get('Content-Length') ?? '0');
    if (declared > this.maxBytes) throw new PayloadTooLargeError(this.maxBytes);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength > this.maxBytes) throw new PayloadTooLargeError(this.maxBytes);
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes));
    } catch {
      throw ValidationError.single('', 'json', 'The request body is not valid JSON.');
    }
  }
}

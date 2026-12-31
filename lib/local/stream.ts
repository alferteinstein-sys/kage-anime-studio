import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { AppError } from "../errors";

export async function streamLocalFile(
  request: Request,
  filePath: string,
  contentType: string,
  downloadName?: string,
): Promise<Response> {
  const info = await stat(filePath).catch(() => null);
  if (!info || !info.isFile()) {
    throw new AppError(404, "This video file is not on disk. Render the film again.");
  }

  const headers = new Headers({
    "Content-Type": contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
  });
  if (downloadName) {
    headers.set("Content-Disposition", `attachment; filename="${downloadName}"`);
  } else {
    headers.set("Content-Disposition", "inline");
  }

  const rangeHeader = request.headers.get("range");
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match || (match[1] === "" && match[2] === "")) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${info.size}` },
      });
    }

    let start: number;
    let end: number;
    if (match[1] === "") {
      const suffix = Number(match[2]);
      start = Math.max(0, info.size - suffix);
      end = info.size - 1;
    } else {
      start = Number(match[1]);
      end = match[2] === "" ? info.size - 1 : Math.min(Number(match[2]), info.size - 1);
    }

    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= info.size) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${info.size}` },
      });
    }

    headers.set("Content-Length", String(end - start + 1));
    headers.set("Content-Range", `bytes ${start}-${end}/${info.size}`);
    const stream = createReadStream(filePath, { start, end });
    return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
      status: 206,
      headers,
    });
  }

  headers.set("Content-Length", String(info.size));
  const stream = createReadStream(filePath);
  return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
    status: 200,
    headers,
  });
}

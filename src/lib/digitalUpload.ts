import { DIGITAL_UPLOAD_LIMIT_BYTES } from "../types/digital";
import type { DigitalProductType } from "../types/digital";

type UploadKind = "product" | "preview";

interface UploadResponse {
  fileUrl?: string;
  previewUrl?: string;
  error?: string;
  allowed?: string[];
}

export class DigitalUploadError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
    readonly allowed?: string[],
  ) {
    super(message);
    this.name = "DigitalUploadError";
  }
}

export async function uploadDigitalAsset(
  kind: UploadKind,
  file: File,
  productType?: DigitalProductType,
): Promise<string> {
  if (file.size > DIGITAL_UPLOAD_LIMIT_BYTES) {
    throw new DigitalUploadError("Файл превышает лимит 100 МиБ.", 413, "too_large");
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/octet-stream",
    "X-File-Name": encodeURIComponent(file.name),
  };
  if (productType) headers["X-Product-Type"] = productType;

  let response: Response;
  try {
    response = await fetch(kind === "product" ? "/api/digital/upload" : "/api/digital/preview", {
      method: "POST",
      headers,
      credentials: "include",
      body: file,
    });
  } catch (error) {
    console.error("[digital upload] network request failed", { kind, filename: file.name, error });
    throw new DigitalUploadError("Не удалось связаться с сервером. Проверьте соединение и повторите загрузку.");
  }

  let data: UploadResponse;
  try {
    data = await response.json() as UploadResponse;
  } catch (error) {
    console.error("[digital upload] invalid server response", { kind, status: response.status, error });
    throw new DigitalUploadError(`Сервер вернул некорректный ответ (${response.status}).`, response.status, "invalid_response");
  }

  if (!response.ok) {
    const code = data.error || "upload_failed";
    console.error("[digital upload] server rejected file", {
      kind,
      filename: file.name,
      status: response.status,
      code,
      allowed: data.allowed,
    });
    throw new DigitalUploadError(
      uploadErrorMessage(response.status, code, data.allowed),
      response.status,
      code,
      data.allowed,
    );
  }

  const url = kind === "product" ? data.fileUrl : data.previewUrl;
  if (!url) {
    throw new DigitalUploadError("Сервер не вернул ссылку на загруженный файл.", response.status, "missing_url");
  }
  if (kind === "product") return url;
  return new URL(url, typeof window === "undefined" ? "http://localhost" : window.location.origin).toString();
}

export function uploadErrorMessage(status: number, code: string, allowed?: string[]): string {
  if (status === 401 || code === "no_session") return "Сессия истекла. Войдите в аккаунт и повторите загрузку.";
  if (status === 413 || code === "too_large") return "Файл превышает лимит 100 МиБ.";
  if (status === 400 && (code === "bad_file_format" || code === "bad_preview_format")) {
    return `Формат файла не поддерживается${allowed?.length ? `. Разрешены: ${allowed.join(", ")}` : ""}.`;
  }
  if (status === 403 || code === "forbidden") return "У вас нет прав на загрузку этого файла.";
  return `Не удалось загрузить файл (${status}: ${code}).`;
}

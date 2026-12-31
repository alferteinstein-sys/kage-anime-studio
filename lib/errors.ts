import { NextResponse } from "next/server";

export class AppError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "AppError";
    this.status = status;
  }
}

export function errorResponse(error: unknown): NextResponse {
  if (error instanceof AppError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("[kage] unexpected error", error);
  return NextResponse.json(
    { error: "Something went wrong in the studio. Try again." },
    { status: 500 },
  );
}

export function formText(form: FormData, name: string, maxLength: number): string {
  const value = form.get(name);
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

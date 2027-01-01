import { NextRequest, NextResponse } from "next/server";
import { AppError, errorResponse } from "@/lib/errors";
import { addBug, listBugs, markBugFixed } from "@/lib/local/bugs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const NO_STORE = { "Cache-Control": "no-store" };
const MAX_TEXT = 2000;
const MAX_CONTACT = 160;

export async function GET() {
  try {
    const bugs = (await listBugs()).slice().reverse();
    return NextResponse.json({ bugs }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => {
      throw new AppError(400, "The report could not be read. Try again.");
    })) as { text?: unknown; contact?: unknown; page?: unknown };
    const text = typeof body.text === "string" ? body.text.trim().slice(0, MAX_TEXT) : "";
    if (text.length < 3) {
      throw new AppError(400, "Write a few words about what went wrong.");
    }
    const contact = typeof body.contact === "string" ? body.contact.trim().slice(0, MAX_CONTACT) : "";
    const page = typeof body.page === "string" ? body.page.trim().slice(0, 200) : "";
    const bug = await addBug({ text, contact, page });
    console.log(`[kage] bug report ${bug.id}: ${text.slice(0, 200)}`);
    return NextResponse.json({ bug }, { status: 201, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Marks a report as fixed or open again. Used by the person fixing the bugs. */
export async function PATCH(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as { id?: unknown; fixed?: unknown } | null;
    const id = body && typeof body.id === "string" ? body.id : "";
    if (!id) throw new AppError(400, "A report id is needed.");
    const fixed = body?.fixed !== false;
    const bug = await markBugFixed(id, fixed);
    if (!bug) throw new AppError(404, "That report was not found. It may have been cleared by an update.");
    return NextResponse.json({ bug }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

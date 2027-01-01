"use client";

import { useState, type CSSProperties, type FormEvent } from "react";

const wrapStyle: CSSProperties = {
  maxWidth: "var(--maxw)",
  margin: "0 auto",
  padding: "20px var(--pad) 60px",
};

const cardStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 12,
  padding: "26px 24px 28px",
  border: "1px solid rgba(166, 140, 255, 0.18)",
  borderRadius: 18,
  background: "rgba(10, 10, 22, 0.62)",
};

const inputStyle: CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "12px 14px",
  border: "1px solid rgba(166, 140, 255, 0.22)",
  borderRadius: 12,
  background: "rgba(4, 4, 12, 0.7)",
  color: "inherit",
  font: "inherit",
  fontSize: 14,
};

/**
 * A small box at the bottom of the page where anyone using the studio can
 * describe a bug. The report is saved by the server and read by whoever
 * maintains the app, who then fixes it.
 */
export default function BugReport() {
  const [text, setText] = useState("");
  const [contact, setContact] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = text.trim();
    if (body.length < 3) {
      setState("error");
      setMessage("Write a few words about what went wrong.");
      return;
    }
    setState("sending");
    setMessage(null);
    try {
      const response = await fetch("/api/bugs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text: body,
          contact: contact.trim(),
          page: typeof window !== "undefined" ? window.location.href : "",
        }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error || "The report could not be sent. Try again.");
      }
      setText("");
      setContact("");
      setState("sent");
      setMessage("Thanks. Your report is in. It gets fixed in the next update.");
    } catch (error) {
      setState("error");
      setMessage(error instanceof Error ? error.message : "The report could not be sent. Try again.");
    }
  }

  return (
    <section id="report-bug" aria-labelledby="bug-title" style={wrapStyle}>
      <div style={cardStyle}>
        <span className="eyebrow">Found a bug?</span>
        <h2 id="bug-title" style={{ margin: 0, fontSize: "clamp(22px, 3vw, 30px)", lineHeight: 1.15 }}>
          Tell us what went wrong
        </h2>
        <p style={{ margin: 0, maxWidth: "62ch", color: "var(--dim)", fontSize: 14, lineHeight: 1.55 }}>
          Describe the problem in your own words. Your report goes to the builder, who fixes
          bugs and puts an update out.
        </p>
        <form onSubmit={send} style={{ display: "flex", flexDirection: "column", gap: 16, marginTop: 6 }}>
          <div className="field-block">
            <label className="field-label" htmlFor="bug-text">
              <span>What went wrong?</span>
              <span className="field-count">{text.length}/2000</span>
            </label>
            <textarea
              id="bug-text"
              className="story-input"
              value={text}
              onChange={(event) => {
                setText(event.target.value.slice(0, 2000));
                if (state === "sent" || state === "error") {
                  setState("idle");
                  setMessage(null);
                }
              }}
              maxLength={2000}
              rows={4}
              placeholder="Example: the film stopped at shot 2 and showed an error."
            />
          </div>
          <div className="field-block">
            <label className="field-label" htmlFor="bug-contact">
              <span>Your email or name (optional)</span>
            </label>
            <input
              id="bug-contact"
              style={inputStyle}
              type="text"
              value={contact}
              onChange={(event) => setContact(event.target.value.slice(0, 160))}
              maxLength={160}
              placeholder="So we can ask you more about it"
            />
          </div>
          <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 14 }}>
            <button type="submit" className="btn btn-lime" disabled={state === "sending"}>
              {state === "sending" ? "Sending report…" : "Send bug report"}
            </button>
            {message ? (
              <span
                role="status"
                style={{ fontSize: 13, color: state === "error" ? "#ff8a8a" : "var(--lime)" }}
              >
                {message}
              </span>
            ) : null}
          </div>
        </form>
      </div>
    </section>
  );
}

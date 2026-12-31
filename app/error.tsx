"use client";

import { AlertCircle, RotateCcw } from "lucide-react";

/** Shown if the studio page hits an unexpected error, so the screen is never blank. */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="site">
      <section
        className="empty-board"
        role="alert"
        style={{ maxWidth: 520, margin: "12vh auto", textAlign: "center" }}
      >
        <span className="empty-icon">
          <AlertCircle size={26} />
        </span>
        <h3>The studio stopped.</h3>
        <p>{error?.message || "Something went wrong on this page. Nothing was lost."}</p>
        <div
          style={{
            display: "flex",
            gap: 10,
            justifyContent: "center",
            flexWrap: "wrap",
            marginTop: 16,
          }}
        >
          <button type="button" className="btn btn-primary btn-small" onClick={() => reset()}>
            <RotateCcw size={15} />
            Try again
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => window.location.reload()}
          >
            Reload the page
          </button>
        </div>
      </section>
    </main>
  );
}

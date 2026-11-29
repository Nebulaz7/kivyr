"use client";

import { useState } from "react";
import { Button } from "@ui-sdk/react/button";

/**
 * Copy-to-clipboard button. Uses the UI SDK `Button` for its focus/disabled
 * semantics; the label flips to "Copied" for a moment on success.
 */
export function CopyCommand({
  text,
  label = "Copy",
  className = "",
}: {
  text: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  function copy() {
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => {
        // Clipboard can be blocked (insecure context); stay quiet.
      });
  }

  return (
    <Button onClick={copy} className={className} aria-live="polite">
      {copied ? "Copied" : label}
    </Button>
  );
}

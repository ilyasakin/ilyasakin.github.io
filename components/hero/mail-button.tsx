"use client";

import { useEffect, useState } from "react";
import { Mail } from "../icons";
import style from "./hero.module.scss";

const email = "me@ilyasakin.dev";

export default function MailButton() {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copyEmail() {
    try {
      await navigator.clipboard.writeText(email);
      setCopied(true);
    } catch {
      window.location.href = "mailto:" + email;
    }
  }

  return (
    <button
      type="button"
      className={style.hero__link}
      onClick={copyEmail}
      title={email}
      aria-label={`Copy email address: ${email}`}
    >
      <Mail aria-hidden="true" />
      <span role="status">{copied ? "Copied!" : "Email"}</span>
    </button>
  );
}

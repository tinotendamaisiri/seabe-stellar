"use client";

import Link from "next/link";
import { useMine } from "./useMine";

/** The way to someone's own page, whether they are logged in or not. */
export function LogIn({ className, onClick }: { className?: string; onClick?: () => void }) {
  const mine = useMine();
  return (
    <Link href={mine ? `/w/${mine}` : "/login"} className={className} onClick={onClick}>
      {mine ? "My account" : "Log in"}
    </Link>
  );
}

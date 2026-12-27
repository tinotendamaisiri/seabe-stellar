"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { MouseEvent } from "react";
import { accountsHere } from "@/lib/device";

/** Straight into the account on this device. With none, or several, it leads to the form. */
export function LogIn({ className, onClick }: { className?: string; onClick?: () => void }) {
  const router = useRouter();

  function open(event: MouseEvent) {
    onClick?.();
    const [mine, ...others] = accountsHere();
    if (!mine || others.length > 0) return;
    event.preventDefault();
    router.push(`/w/${mine.address}`);
  }

  return (
    <Link href="/#try" className={className} onClick={open}>
      Log in
    </Link>
  );
}

"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function LogoutButton({ compact = false }: { compact?: boolean }) {
  const router = useRouter();

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={
        compact
          ? "w-full h-9 px-0 text-xs"
          : "w-full text-xs"
      }
      title="Sign out"
      aria-label="Sign out"
      onClick={async () => {
        await fetch("/api/auth/logout", { method: "POST" });
        router.replace("/login");
        router.refresh();
      }}
    >
      {compact ? <LogOut className="size-4" aria-hidden /> : "Sign out"}
    </Button>
  );
}

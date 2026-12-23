"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { PRESS } from "@/components/pending";
import { RAIL_LABEL } from "@/components/sidebar-nav";
import { cn } from "@/lib/utils";
import { refreshData } from "./actions";

/** Reloads what the Sheet holds now. `rail` is the side rail's wide button. */
export function RefreshButton({ rail = false }: { rail?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      aria-label="รีเฟรชข้อมูล"
      title={pending ? "กำลังโหลด…" : "รีเฟรชข้อมูล"}
      className={cn(
        "rounded-full bg-white/80 text-foreground ring-1 ring-black/[0.05] outline-none hover:bg-white focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60",
        rail ? cn(PRESS, "relative flex h-10 w-full items-center gap-3 overflow-hidden pr-4 hover:shadow-[0_8px_20px_-8px_rgba(0,0,0,0.25)]") : "grid size-10 place-items-center transition-colors",
      )}
      onClick={() =>
        start(async () => {
          await refreshData();
          router.refresh();
          toast.success("โหลดข้อมูลล่าสุดแล้ว");
        })
      }
    >
      {rail ? (
        <>
          <span className="grid size-10 shrink-0 place-items-center">
            <RefreshCw className={cn("size-4", pending && "animate-spin")} aria-hidden />
          </span>
          <span className={cn(RAIL_LABEL, "absolute inset-x-10 top-0 flex-none text-center leading-10")}>รีเฟรชข้อมูล</span>
        </>
      ) : (
        <RefreshCw className={cn("size-4", pending && "animate-spin")} aria-hidden />
      )}
    </button>
  );
}

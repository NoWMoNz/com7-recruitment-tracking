"use client";

import { ExternalLink } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export interface EvidencePhoto {
  href: string;
  positionName: string;
  branchName: string;
  reason?: string;
}

/** A Cancel/Hold evidence photo shown large in the page, with a link to open it in a new tab. */
export function EvidenceDialog({ photo, onClose }: { photo: EvidencePhoto | null; onClose: () => void }) {
  return (
    <Dialog open={photo !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-3xl p-6 sm:max-w-2xl">
        {photo && (
          <>
            <DialogHeader>
              <DialogTitle className="font-heading text-xl font-medium">รูปหลักฐาน · {photo.positionName}</DialogTitle>
              <DialogDescription>
                {photo.branchName}
                {photo.reason && ` · ${photo.reason}`}
              </DialogDescription>
            </DialogHeader>
            {/* eslint-disable-next-line @next/next/no-img-element -- private evidence served by our own route */}
            <img src={photo.href} alt={`รูปหลักฐานของ ${photo.positionName} ${photo.branchName}`} className="max-h-[70vh] w-full rounded-2xl bg-muted object-contain" />
            <DialogFooter>
              <a
                href={photo.href}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-sm text-muted-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <ExternalLink className="size-3.5" aria-hidden />
                เปิดในแท็บใหม่
              </a>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

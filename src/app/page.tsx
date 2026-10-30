"use client";

import LocalPlayerApp from "@/components/LocalPlayerApp";

/** The installable Android build is local-first and requires no server. */
export default function MusicHoloApp() {
  return <LocalPlayerApp />;
}

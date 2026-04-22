"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

function OpenDriveFile() {
  const params = useSearchParams();
  const url = params.get("url");

  useEffect(() => {
    if (url) {
      window.location.replace(url);
    }
  }, [url]);

  return null;
}

export default function OpenDrivePage() {
  return (
    <Suspense>
      <OpenDriveFile />
    </Suspense>
  );
}

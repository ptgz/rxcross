import { headers } from "next/headers";
import { RxCrossWorkspace } from "@/components/RxCrossWorkspace";
import { resolveInitialRegion } from "@/lib/region";

export const instant = false;

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [resolvedSearchParams, requestHeaders] = await Promise.all([
    searchParams,
    headers(),
  ]);

  const initialRegion = resolveInitialRegion({
    urlRegion: resolvedSearchParams.region,
    countryHeader: requestHeaders.get("x-vercel-ip-country"),
    acceptLanguage: requestHeaders.get("accept-language"),
  });

  return <RxCrossWorkspace initialRegion={initialRegion} />;
}

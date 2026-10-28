import type { Instrumentation } from "next";
import { reportError } from "@/lib/monitoring";

// Every uncaught error while rendering a page, a route or a server action.
export const onRequestError: Instrumentation.onRequestError = async (error, request) => {
  await reportError(error, {
    runtime: "server",
    path: request.path,
    digest: (error as { digest?: string })?.digest,
  });
};

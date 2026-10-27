// Every page reads the user's session, so nothing is cached between requests:
// the default (no incremental cache) is the right choice and needs no R2.
import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig({});

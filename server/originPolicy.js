export function createOriginValidator(configuredOrigins) {
    return function isAllowedOrigin(origin) {
        if (!origin) return true;

        try {
            const url = new URL(origin);
            const hostname = url.hostname.replace(/^\\[|\\]$/g, "");

            const isLocal =
                hostname === "localhost" ||
                hostname === "127.0.0.1" ||
                hostname === "::1" ||
                hostname.startsWith("192.168.") ||
                hostname.startsWith("10.") ||
                /^172\.(1[6-9]|2\d|3[01])\./.test(hostname);

            return isLocal || configuredOrigins.has(origin);
        } catch {
            return false;
        }
    };
}

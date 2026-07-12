"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.shouldUseIndex = shouldUseIndex;
exports.buildFallbackList = buildFallbackList;
exports.scrapeURLWithEngine = scrapeURLWithEngine;
exports.getEngineMaxReasonableTime = getEngineMaxReasonableTime;
const config_1 = require("../../../config");
const document_1 = require("./document");
const fire_engine_1 = require("./fire-engine");
const data_layer_1 = require("./data-layer");
const pdf_1 = require("./pdf");
const fetch_1 = require("./fetch");
const playwright_1 = require("./playwright");
const index_1 = require("./index/index");
const wikipedia_1 = require("./wikipedia");
const x_twitter_1 = require("./x-twitter");
const services_1 = require("../../../services");
const format_utils_1 = require("../../../lib/format-utils");
const types_1 = require("../../../controllers/v2/types");
const error_1 = require("../error");
const data_layer_2 = require("../../../lib/data-layer");
const useFireEngine = config_1.config.FIRE_ENGINE_BETA_URL !== "" &&
    config_1.config.FIRE_ENGINE_BETA_URL !== undefined;
const usePlaywright = config_1.config.PLAYWRIGHT_MICROSERVICE_URL !== "" &&
    config_1.config.PLAYWRIGHT_MICROSERVICE_URL !== undefined;
const useWikipedia = config_1.config.WIKIPEDIA_ENTERPRISE_USERNAME !== undefined &&
    config_1.config.WIKIPEDIA_ENTERPRISE_USERNAME !== "" &&
    config_1.config.WIKIPEDIA_ENTERPRISE_PASSWORD !== undefined &&
    config_1.config.WIKIPEDIA_ENTERPRISE_PASSWORD !== "";
const useXTwitter = (config_1.config.XAI_API_KEY !== undefined && config_1.config.XAI_API_KEY !== "") ||
    config_1.config.USE_DB_AUTHENTICATION === true;
const engines = [
    ...(useXTwitter ? ["x-twitter"] : []),
    ...(useWikipedia ? ["wikipedia"] : []),
    ...(services_1.useIndex ? ["index", "index;documents"] : []),
    ...(useFireEngine
        ? [
            "fire-engine;chrome-cdp",
            "fire-engine;chrome-cdp;stealth",
            "fire-engine(retry);chrome-cdp",
            "fire-engine(retry);chrome-cdp;stealth",
            "fire-engine;tlsclient",
            "fire-engine;tlsclient;stealth",
        ]
        : []),
    ...(usePlaywright ? ["playwright"] : []),
    "fetch",
    "pdf",
    "document",
];
const featureFlags = [
    "actions",
    "waitFor",
    "screenshot",
    "screenshot@fullScreen",
    "pdf",
    "document",
    "audio",
    "video",
    "atsv",
    "location",
    "mobile",
    "skipTlsVerification",
    "useFastMode",
    "stealthProxy",
    "branding",
    "disableAdblock",
];
const featureFlagOptions = {
    actions: { priority: 20 },
    waitFor: { priority: 1 },
    screenshot: { priority: 10 },
    "screenshot@fullScreen": { priority: 10 },
    pdf: { priority: 100 },
    document: { priority: 100 },
    audio: { priority: 100 },
    video: { priority: 100 },
    atsv: { priority: 90 }, // NOTE: should atsv force to tlsclient? adjust priority if not
    useFastMode: { priority: 90 },
    location: { priority: 10 },
    mobile: { priority: 10 },
    skipTlsVerification: { priority: 10 },
    stealthProxy: { priority: 20 },
    branding: { priority: 20 }, // Requires CDP executeJavascript
    disableAdblock: { priority: 10 },
};
const engineHandlers = {
    "data-layer": data_layer_1.scrapeURLWithDataLayer,
    index: index_1.scrapeURLWithIndex,
    "index;documents": index_1.scrapeURLWithIndex,
    "fire-engine;chrome-cdp": fire_engine_1.scrapeURLWithFireEngineChromeCDP,
    "fire-engine(retry);chrome-cdp": fire_engine_1.scrapeURLWithFireEngineChromeCDP,
    "fire-engine;chrome-cdp;stealth": fire_engine_1.scrapeURLWithFireEngineChromeCDP,
    "fire-engine(retry);chrome-cdp;stealth": fire_engine_1.scrapeURLWithFireEngineChromeCDP,
    "fire-engine;tlsclient": fire_engine_1.scrapeURLWithFireEngineTLSClient,
    "fire-engine;tlsclient;stealth": fire_engine_1.scrapeURLWithFireEngineTLSClient,
    playwright: playwright_1.scrapeURLWithPlaywright,
    fetch: fetch_1.scrapeURLWithFetch,
    pdf: pdf_1.scrapePDF,
    document: document_1.scrapeDocument,
    wikipedia: wikipedia_1.scrapeURLWithWikipedia,
    "x-twitter": x_twitter_1.scrapeURLWithXTwitter,
};
const engineMRTs = {
    "data-layer": data_layer_1.dataLayerMaxReasonableTime,
    index: index_1.indexMaxReasonableTime,
    "index;documents": index_1.indexMaxReasonableTime,
    "fire-engine;chrome-cdp": meta => (0, fire_engine_1.fireEngineMaxReasonableTime)(meta, "chrome-cdp"),
    "fire-engine(retry);chrome-cdp": meta => (0, fire_engine_1.fireEngineMaxReasonableTime)(meta, "chrome-cdp"),
    "fire-engine;chrome-cdp;stealth": meta => (0, fire_engine_1.fireEngineMaxReasonableTime)(meta, "chrome-cdp"),
    "fire-engine(retry);chrome-cdp;stealth": meta => (0, fire_engine_1.fireEngineMaxReasonableTime)(meta, "chrome-cdp"),
    "fire-engine;tlsclient": meta => (0, fire_engine_1.fireEngineMaxReasonableTime)(meta, "tlsclient"),
    "fire-engine;tlsclient;stealth": meta => (0, fire_engine_1.fireEngineMaxReasonableTime)(meta, "tlsclient"),
    playwright: playwright_1.playwrightMaxReasonableTime,
    fetch: fetch_1.fetchMaxReasonableTime,
    pdf: pdf_1.pdfMaxReasonableTime,
    document: document_1.documentMaxReasonableTime,
    wikipedia: wikipedia_1.wikipediaMaxReasonableTime,
    "x-twitter": x_twitter_1.xTwitterMaxReasonableTime,
};
const engineOptions = {
    "data-layer": {
        features: {
            actions: false,
            waitFor: false,
            screenshot: false,
            "screenshot@fullScreen": false,
            pdf: false,
            document: false,
            audio: false,
            video: false,
            atsv: false,
            location: false,
            mobile: false,
            skipTlsVerification: true,
            useFastMode: true,
            stealthProxy: false,
            branding: false,
            disableAdblock: false,
        },
        quality: 2000,
    },
    index: {
        features: {
            actions: false,
            waitFor: true,
            screenshot: true,
            "screenshot@fullScreen": true,
            pdf: false,
            document: false,
            audio: false,
            video: false,
            atsv: false,
            mobile: true,
            location: true,
            skipTlsVerification: true,
            useFastMode: true,
            stealthProxy: true,
            branding: false,
            disableAdblock: true,
        },
        quality: 1000, // index should always be tried first
    },
    "fire-engine;chrome-cdp": {
        features: {
            actions: true,
            waitFor: true, // through actions transform
            screenshot: true, // through actions transform
            "screenshot@fullScreen": true, // through actions transform
            pdf: false,
            document: false,
            audio: true,
            video: true,
            atsv: false,
            location: true,
            mobile: true,
            skipTlsVerification: true,
            useFastMode: false,
            stealthProxy: false,
            branding: true,
            disableAdblock: false,
        },
        quality: 50,
    },
    "fire-engine(retry);chrome-cdp": {
        features: {
            actions: true,
            waitFor: true, // through actions transform
            screenshot: true, // through actions transform
            "screenshot@fullScreen": true, // through actions transform
            pdf: false,
            document: false,
            audio: true,
            video: true,
            atsv: false,
            location: true,
            mobile: true,
            skipTlsVerification: true,
            useFastMode: false,
            stealthProxy: false,
            branding: true,
            disableAdblock: false,
        },
        quality: 45,
    },
    "index;documents": {
        features: {
            actions: false,
            waitFor: true,
            screenshot: true,
            "screenshot@fullScreen": true,
            pdf: true,
            document: true,
            audio: false,
            video: false,
            atsv: false,
            location: true,
            mobile: true,
            skipTlsVerification: true,
            useFastMode: true,
            stealthProxy: true,
            branding: false,
            disableAdblock: false,
        },
        quality: -1,
    },
    "fire-engine;chrome-cdp;stealth": {
        features: {
            actions: true,
            waitFor: true, // through actions transform
            screenshot: true, // through actions transform
            "screenshot@fullScreen": true, // through actions transform
            pdf: false,
            document: false,
            audio: true,
            video: true,
            atsv: false,
            location: true,
            mobile: true,
            skipTlsVerification: true,
            useFastMode: false,
            stealthProxy: true,
            branding: true,
            disableAdblock: false,
        },
        quality: -2,
    },
    "fire-engine(retry);chrome-cdp;stealth": {
        features: {
            actions: true,
            waitFor: true, // through actions transform
            screenshot: true, // through actions transform
            "screenshot@fullScreen": true, // through actions transform
            pdf: false,
            document: false,
            audio: true,
            video: true,
            atsv: false,
            location: true,
            mobile: true,
            skipTlsVerification: true,
            useFastMode: false,
            stealthProxy: true,
            branding: true,
            disableAdblock: false,
        },
        quality: -5,
    },
    playwright: {
        features: {
            actions: true,
            waitFor: true,
            screenshot: false,
            "screenshot@fullScreen": false,
            pdf: false,
            document: false,
            audio: false,
            video: false,
            atsv: false,
            location: false,
            mobile: false,
            skipTlsVerification: true,
            useFastMode: false,
            stealthProxy: false,
            branding: false,
            disableAdblock: false,
        },
        quality: 20,
    },
    "fire-engine;tlsclient": {
        features: {
            actions: false,
            waitFor: false,
            screenshot: false,
            "screenshot@fullScreen": false,
            pdf: false,
            document: false,
            audio: true,
            video: true,
            atsv: true,
            location: true,
            mobile: false,
            skipTlsVerification: true,
            useFastMode: true,
            stealthProxy: false,
            branding: false,
            disableAdblock: false,
        },
        quality: 10,
    },
    "fire-engine;tlsclient;stealth": {
        features: {
            actions: false,
            waitFor: false,
            screenshot: false,
            "screenshot@fullScreen": false,
            pdf: false,
            document: false,
            audio: true,
            video: true,
            atsv: true,
            location: true,
            mobile: false,
            skipTlsVerification: true,
            useFastMode: true,
            stealthProxy: true,
            branding: false,
            disableAdblock: false,
        },
        quality: -15,
    },
    fetch: {
        features: {
            actions: false,
            waitFor: false,
            screenshot: false,
            "screenshot@fullScreen": false,
            pdf: false,
            document: false,
            audio: false,
            video: false,
            atsv: false,
            location: false,
            mobile: false,
            skipTlsVerification: true,
            useFastMode: true,
            stealthProxy: false,
            branding: false,
            disableAdblock: false,
        },
        quality: 5,
    },
    pdf: {
        features: {
            actions: false,
            waitFor: false,
            screenshot: false,
            "screenshot@fullScreen": false,
            pdf: true,
            document: false,
            audio: false,
            video: false,
            atsv: false,
            location: false,
            mobile: false,
            skipTlsVerification: false,
            useFastMode: true,
            stealthProxy: true, // kinda...
            branding: false,
            disableAdblock: true,
        },
        quality: -20,
    },
    document: {
        features: {
            actions: false,
            waitFor: false,
            screenshot: false,
            "screenshot@fullScreen": false,
            pdf: false,
            document: true,
            audio: false,
            video: false,
            atsv: false,
            location: false,
            mobile: false,
            skipTlsVerification: false,
            useFastMode: true,
            stealthProxy: true, // kinda...
            branding: false,
            disableAdblock: true,
        },
        quality: -20,
    },
    wikipedia: {
        features: {
            actions: false,
            waitFor: false,
            screenshot: false,
            "screenshot@fullScreen": false,
            pdf: false,
            document: false,
            audio: false,
            video: false,
            atsv: false,
            location: false,
            mobile: false,
            skipTlsVerification: true,
            useFastMode: true,
            stealthProxy: false,
            branding: false,
            disableAdblock: true,
        },
        quality: 500, // below index (1000) so cache is tried first, above fire-engine (50)
    },
    "x-twitter": {
        features: {
            actions: false,
            waitFor: false,
            screenshot: false,
            "screenshot@fullScreen": false,
            pdf: false,
            document: false,
            audio: false,
            video: false,
            atsv: false,
            location: false,
            mobile: false,
            skipTlsVerification: true,
            useFastMode: true,
            stealthProxy: false,
            branding: false,
            disableAdblock: true,
        },
        quality: 1500,
    },
};
function shouldUseIndex(meta) {
    if (meta.internalOptions.isParse) {
        return false;
    }
    // Skip index if screenshot format has custom viewport or quality settings
    const screenshotFormat = (0, format_utils_1.hasFormatOfType)(meta.options.formats, "screenshot");
    const hasCustomScreenshotSettings = screenshotFormat?.viewport !== undefined ||
        screenshotFormat?.quality !== undefined;
    return (services_1.useIndex &&
        config_1.config.FIRECRAWL_INDEX_WRITE_ONLY !== true &&
        !(0, format_utils_1.hasFormatOfType)(meta.options.formats, "changeTracking") &&
        !(0, format_utils_1.hasFormatOfType)(meta.options.formats, "branding") &&
        // Skip index if a non-default PDF maxPages is specified
        (0, types_1.getPDFMaxPages)(meta.options.parsers) === undefined &&
        !hasCustomScreenshotSettings &&
        meta.options.maxAge !== 0 &&
        (meta.options.headers === undefined ||
            Object.keys(meta.options.headers).length === 0) &&
        (meta.options.actions === undefined || meta.options.actions.length === 0) &&
        meta.options.profile === undefined);
}
async function buildFallbackList(meta) {
    if (!meta.internalOptions.agentIndexOnly &&
        (await (0, data_layer_2.canUseDataLayerForRequest)({
            url: meta.rewrittenUrl ?? meta.url,
            formats: meta.options.formats,
            actions: meta.options.actions,
            headers: meta.options.headers,
            waitFor: meta.options.waitFor,
            mobile: meta.options.mobile,
            location: meta.options.location,
            proxy: meta.options.proxy,
            blockAds: meta.options.blockAds,
            zeroDataRetention: meta.internalOptions.zeroDataRetention,
            lockdown: meta.options.lockdown,
            flags: meta.internalOptions.teamFlags ?? null,
        }))) {
        return [
            {
                engine: "data-layer",
                unsupportedFeatures: new Set(),
            },
        ];
    }
    const shouldPrioritizeTlsClient = meta.options.__experimental_engpicker
        ? (await (0, services_1.queryEngpickerVerdict)(meta.options.__experimental_omceDomain ?? new URL(meta.url).hostname)) === "TlsClientOk"
        : false;
    const _engines = [
        ...engines,
        // enable fire-engine in self-hosted testing environment when mocks are supplied
        ...(!useFireEngine && meta.mock !== null
            ? [
                "fire-engine;chrome-cdp",
                "fire-engine(retry);chrome-cdp",
                "fire-engine;chrome-cdp;stealth",
                "fire-engine(retry);chrome-cdp;stealth",
                // "fire-engine;tlsclient",
                // "fire-engine;tlsclient;stealth",
            ]
            : []),
    ];
    if (meta.options.lockdown) {
        const indexEngines = services_1.useIndex ? ["index", "index;documents"] : [];
        _engines.length = 0;
        _engines.push(...indexEngines);
        meta.internalOptions.forceEngine = indexEngines;
    }
    else if (meta.internalOptions.agentIndexOnly) {
        const indexEngines = services_1.useIndex ? ["index", "index;documents"] : [];
        _engines.length = 0;
        _engines.push(...indexEngines);
        meta.internalOptions.forceEngine = indexEngines;
    }
    else if (!shouldUseIndex(meta)) {
        const indexIndex = _engines.indexOf("index");
        if (indexIndex !== -1) {
            _engines.splice(indexIndex, 1);
        }
        const indexDocumentsIndex = _engines.indexOf("index;documents");
        if (indexDocumentsIndex !== -1) {
            _engines.splice(indexDocumentsIndex, 1);
        }
    }
    if (!(0, wikipedia_1.isWikimediaUrl)(meta.url) || Math.random() >= 0.5) {
        const wikiIndex = _engines.indexOf("wikipedia");
        if (wikiIndex !== -1) {
            _engines.splice(wikiIndex, 1);
        }
    }
    if ((0, x_twitter_1.isXTwitterUrl)(meta.url) && _engines.includes("x-twitter")) {
        _engines.length = 0;
        _engines.push("x-twitter");
    }
    else if (!(0, x_twitter_1.isXTwitterUrl)(meta.url)) {
        const xTwitterIndex = _engines.indexOf("x-twitter");
        if (xTwitterIndex !== -1) {
            _engines.splice(xTwitterIndex, 1);
        }
    }
    const prioritySum = [...meta.featureFlags].reduce((a, x) => a + featureFlagOptions[x].priority, 0);
    const priorityThreshold = Math.floor(prioritySum / 2);
    let selectedEngines = [];
    const currentEngines = meta.internalOptions.forceEngine !== undefined
        ? Array.isArray(meta.internalOptions.forceEngine)
            ? meta.internalOptions.forceEngine
            : [meta.internalOptions.forceEngine]
        : _engines;
    for (const engine of currentEngines) {
        const supportedFlags = new Set([
            ...Object.entries(engineOptions[engine].features)
                .filter(([k, v]) => meta.featureFlags.has(k) && v === true)
                .map(([k, _]) => k),
        ]);
        const supportScore = [...supportedFlags].reduce((a, x) => a + featureFlagOptions[x].priority, 0);
        const unsupportedFeatures = new Set([...meta.featureFlags]);
        for (const flag of meta.featureFlags) {
            if (supportedFlags.has(flag)) {
                unsupportedFeatures.delete(flag);
            }
        }
        if (supportScore >= priorityThreshold) {
            selectedEngines.push({ engine, supportScore, unsupportedFeatures });
        }
    }
    // Force playwright engine when actions are requested (self-hosted fix)
    if (meta.featureFlags.has("actions") && usePlaywright) {
        const hasPlaywright = selectedEngines.some(x => x.engine === "playwright");
        if (!hasPlaywright) {
            const unsupportedFeatures = new Set([...meta.featureFlags]);
            for (const flag of meta.featureFlags) {
                if (engineOptions["playwright"].features[flag] === true) {
                    unsupportedFeatures.delete(flag);
                }
            }
            selectedEngines.push({ engine: "playwright", supportScore: 999, unsupportedFeatures });
        }
    }

    // When stealth proxy is explicitly requested (proxy: "stealth" | "enhanced"),
    // restrict the fallback list to engines that actually support it. Stealth
    // engines all carry negative quality, so without this the quality filter
    // below would drop them in favor of a regular positive-quality engine,
    // silently ignoring the user's request and never attempting stealth.
    // The guard keeps the original list if no stealth-capable engine qualified
    // (e.g. self-hosted without fire-engine) so scrapes don't break entirely.
    if (meta.featureFlags.has("stealthProxy")) {
        const stealthCapable = selectedEngines.filter(x => !x.unsupportedFeatures.has("stealthProxy"));
        if (stealthCapable.length > 0) {
            selectedEngines = stealthCapable;
        }
    }
    if (selectedEngines.some(x => engineOptions[x.engine].quality > 0 && !x.engine.startsWith("index"))) {
        selectedEngines = selectedEngines.filter(x => engineOptions[x.engine].quality > 0);
    }
    if (meta.internalOptions.forceEngine === undefined) {
        // retain force engine order
        // THIS SUCKS BUT IT WORKS
        const getEffectiveQuality = (engine) => {
            let quality = engineOptions[engine].quality;
            // When engpicker says TlsClientOk, prioritize tlsclient over CDP/CDPRetry
            if (shouldPrioritizeTlsClient) {
                if (engine === "fire-engine;tlsclient") {
                    quality += 50; // Boost to 60, above CDP (50) but below index (1000)
                }
                else if (engine === "fire-engine;tlsclient;stealth") {
                    quality += 14; // Boost to -1, stays negative but above chrome-cdp;stealth (-2)
                }
            }
            return quality;
        };
        selectedEngines.sort((a, b) => b.supportScore - a.supportScore ||
            getEffectiveQuality(b.engine) - getEffectiveQuality(a.engine));
    }
    meta.logger.info("Selected engines", {
        selectedEngines,
    });
    if (meta.featureFlags.has("branding")) {
        const hasCDPEngine = selectedEngines.some(f => !f.unsupportedFeatures.has("branding"));
        if (!hasCDPEngine) {
            if (meta.featureFlags.has("pdf")) {
                throw new error_1.BrandingNotSupportedError("Branding extraction is only supported for HTML web pages. PDFs are not supported.");
            }
            else if (meta.featureFlags.has("document")) {
                throw new error_1.BrandingNotSupportedError("Branding extraction is only supported for HTML web pages. Documents (docx, xlsx, etc.) are not supported.");
            }
            throw new error_1.BrandingNotSupportedError("Branding extraction requires Chrome CDP (fire-engine).");
        }
    }
    return selectedEngines;
}
async function scrapeURLWithEngine(meta, engine) {
    const fn = engineHandlers[engine];
    const logger = meta.logger.child({
        method: fn.name ?? "scrapeURLWithEngine",
        engine,
    });
    const featureFlags = new Set(meta.featureFlags);
    if (engineOptions[engine].features.stealthProxy &&
        !engine.startsWith("index") // don't force stealth proxy for index
    ) {
        featureFlags.add("stealthProxy");
    }
    const _meta = {
        ...meta,
        logger,
        featureFlags,
    };
    return await fn(_meta);
}
function getEngineMaxReasonableTime(meta, engine) {
    const mrt = engineMRTs[engine];
    // shan't happen - mogery
    if (mrt === undefined) {
        meta.logger.warn("No MRT for engine", { engine });
        return 30000;
    }
    return mrt(meta);
}
//# sourceMappingURL=index.js.map
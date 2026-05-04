import { Actor, log } from 'apify';
import {
    parsePhoneNumber,
    isPossiblePhoneNumber,
    isValidPhoneNumber,
    ParseError,
    parsePhoneNumberWithError,
    type PhoneNumber,
    type CountryCode,
} from 'libphonenumber-js/max';

import type { InputSchema, PhoneValidationResult, LineType, RunSummary } from './types.js';

// ---------------------------------------------------------------------------
// Default input for zero-config runs
// ---------------------------------------------------------------------------
const DEFAULT_INPUT: InputSchema = {
    phoneNumbers: ['+1-555-123-4567', '+44-20-7946-0958'],
    defaultCountryCode: 'US',
    detectCarrier: true,
    detectLineType: true,
    includeTimezone: true,
    includeGeocode: true,
    strictValidation: false,
    outputFormat: 'all',
    onlyValid: false,
    onlyMobile: false,
    maxConcurrency: 50,
};

// ---------------------------------------------------------------------------
// Country → timezone mapping (primary timezone per country)
// ---------------------------------------------------------------------------
const COUNTRY_TIMEZONES: Record<string, string[]> = {
    US: ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles'],
    CA: ['America/Toronto', 'America/Vancouver', 'America/Winnipeg'],
    GB: ['Europe/London'],
    DE: ['Europe/Berlin'],
    FR: ['Europe/Paris'],
    IT: ['Europe/Rome'],
    ES: ['Europe/Madrid'],
    NL: ['Europe/Amsterdam'],
    BE: ['Europe/Brussels'],
    CH: ['Europe/Zurich'],
    AT: ['Europe/Vienna'],
    PL: ['Europe/Warsaw'],
    SE: ['Europe/Stockholm'],
    NO: ['Europe/Oslo'],
    DK: ['Europe/Copenhagen'],
    FI: ['Europe/Helsinki'],
    PT: ['Europe/Lisbon'],
    GR: ['Europe/Athens'],
    RU: ['Europe/Moscow'],
    UA: ['Europe/Kiev'],
    JP: ['Asia/Tokyo'],
    CN: ['Asia/Shanghai'],
    KR: ['Asia/Seoul'],
    IN: ['Asia/Kolkata'],
    AU: ['Australia/Sydney', 'Australia/Melbourne', 'Australia/Brisbane'],
    NZ: ['Pacific/Auckland'],
    SG: ['Asia/Singapore'],
    HK: ['Asia/Hong_Kong'],
    TW: ['Asia/Taipei'],
    TH: ['Asia/Bangkok'],
    VN: ['Asia/Ho_Chi_Minh'],
    MY: ['Asia/Kuala_Lumpur'],
    ID: ['Asia/Jakarta'],
    PH: ['Asia/Manila'],
    PK: ['Asia/Karachi'],
    BD: ['Asia/Dhaka'],
    LK: ['Asia/Colombo'],
    AE: ['Asia/Dubai'],
    SA: ['Asia/Riyadh'],
    IL: ['Asia/Jerusalem'],
    TR: ['Europe/Istanbul'],
    EG: ['Africa/Cairo'],
    ZA: ['Africa/Johannesburg'],
    NG: ['Africa/Lagos'],
    KE: ['Africa/Nairobi'],
    MX: ['America/Mexico_City'],
    BR: ['America/Sao_Paulo', 'America/Manaus'],
    AR: ['America/Argentina/Buenos_Aires'],
    CL: ['America/Santiago'],
    CO: ['America/Bogota'],
    PE: ['America/Lima'],
    VE: ['America/Caracas'],
};

// ---------------------------------------------------------------------------
// Country → region/description mapping
// ---------------------------------------------------------------------------
const COUNTRY_REGIONS: Record<string, string> = {
    US: 'United States',
    CA: 'Canada',
    GB: 'United Kingdom',
    DE: 'Germany',
    FR: 'France',
    IT: 'Italy',
    ES: 'Spain',
    NL: 'Netherlands',
    BE: 'Belgium',
    CH: 'Switzerland',
    AT: 'Austria',
    PL: 'Poland',
    SE: 'Sweden',
    NO: 'Norway',
    DK: 'Denmark',
    FI: 'Finland',
    PT: 'Portugal',
    GR: 'Greece',
    RU: 'Russia',
    UA: 'Ukraine',
    JP: 'Japan',
    CN: 'China',
    KR: 'South Korea',
    IN: 'India',
    AU: 'Australia',
    NZ: 'New Zealand',
    SG: 'Singapore',
    HK: 'Hong Kong',
    TW: 'Taiwan',
    TH: 'Thailand',
    VN: 'Vietnam',
    MY: 'Malaysia',
    ID: 'Indonesia',
    PH: 'Philippines',
    PK: 'Pakistan',
    BD: 'Bangladesh',
    LK: 'Sri Lanka',
    AE: 'United Arab Emirates',
    SA: 'Saudi Arabia',
    IL: 'Israel',
    TR: 'Turkey',
    EG: 'Egypt',
    ZA: 'South Africa',
    NG: 'Nigeria',
    KE: 'Kenya',
    MX: 'Mexico',
    BR: 'Brazil',
    AR: 'Argentina',
    CL: 'Chile',
    CO: 'Colombia',
    PE: 'Peru',
    VE: 'Venezuela',
};

// ---------------------------------------------------------------------------
// Number type → LineType mapping
// libphonenumber-js getType() returns string values
// ---------------------------------------------------------------------------
function mapNumberType(typeStr: string | undefined): LineType {
    switch (typeStr) {
        case 'FIXED_LINE': return 'landline';
        case 'MOBILE': return 'mobile';
        case 'FIXED_LINE_OR_MOBILE': return 'mobile'; // classify as mobile for SMS campaign use
        case 'TOLL_FREE': return 'toll_free';
        case 'PREMIUM_RATE': return 'premium_rate';
        case 'SHARED_COST': return 'shared_cost';
        case 'VOIP': return 'voip';
        case 'PERSONAL_NUMBER': return 'personal';
        case 'PAGER': return 'pager';
        case 'UAN': return 'uan';
        case 'VOICEMAIL': return 'voip';
        default: return 'unknown';
    }
}

// ---------------------------------------------------------------------------
// Unicode digit normalization
// ---------------------------------------------------------------------------
const UNICODE_DIGIT_RANGES: Array<[number, number, number]> = [
    [0x0660, 0x0669, 0x0030], // Arabic-Indic
    [0x06f0, 0x06f9, 0x0030], // Extended Arabic-Indic
    [0x07c0, 0x07c9, 0x0030], // NKo
    [0x0966, 0x096f, 0x0030], // Devanagari
    [0x09e6, 0x09ef, 0x0030], // Bengali
    [0x0a66, 0x0a6f, 0x0030], // Gurmukhi
    [0x0ae6, 0x0aef, 0x0030], // Gujarati
    [0x0b66, 0x0b6f, 0x0030], // Oriya
    [0x0be6, 0x0bef, 0x0030], // Tamil
    [0x0c66, 0x0c6f, 0x0030], // Telugu
    [0x0ce6, 0x0cef, 0x0030], // Kannada
    [0x0d66, 0x0d6f, 0x0030], // Malayalam
    [0x1040, 0x1049, 0x0030], // Myanmar
    [0x17e0, 0x17e9, 0x0030], // Khmer
    [0x1810, 0x1819, 0x0030], // Mongolian
    [0xff10, 0xff19, 0x0030], // Fullwidth
];

function normalizeUnicodeDigits(input: string): string {
    return input
        .split('')
        .map((char) => {
            const code = char.codePointAt(0) ?? 0;
            for (const [start, end, base] of UNICODE_DIGIT_RANGES) {
                if (code >= start && code <= end) {
                    return String.fromCharCode(base + (code - start));
                }
            }
            return char;
        })
        .join('');
}

// ---------------------------------------------------------------------------
// Vanity letter conversion (e.g. 1-800-FLOWERS)
// ---------------------------------------------------------------------------
const VANITY_MAP: Record<string, string> = {
    A: '2', B: '2', C: '2',
    D: '3', E: '3', F: '3',
    G: '4', H: '4', I: '4',
    J: '5', K: '5', L: '5',
    M: '6', N: '6', O: '6',
    P: '7', Q: '7', R: '7', S: '7',
    T: '8', U: '8', V: '8',
    W: '9', X: '9', Y: '9', Z: '9',
};

function convertVanityToDigits(input: string): string {
    return input.replace(/[A-Za-z]/g, (char) => {
        return VANITY_MAP[char.toUpperCase()] ?? char;
    });
}

// ---------------------------------------------------------------------------
// Extension extraction
// ---------------------------------------------------------------------------
function extractExtension(input: string): { cleaned: string; extension: string | null } {
    const extPatterns = [
        /\s*(?:ext\.?|x|extension)\s*(\d+)/i,
        /\s*#\s*(\d+)$/,
    ];
    for (const pattern of extPatterns) {
        const match = input.match(pattern);
        if (match) {
            return {
                cleaned: input.replace(pattern, '').trim(),
                extension: match[1],
            };
        }
    }
    return { cleaned: input, extension: null };
}

// ---------------------------------------------------------------------------
// Trunk prefix normalization (00XX -> +XX, 011XX -> +XX)
// ---------------------------------------------------------------------------
function normalizeTrunkPrefix(input: string): string {
    const s = input.trim();
    if (/^00\d/.test(s)) return '+' + s.slice(2);
    if (/^011\d/.test(s)) return '+' + s.slice(3);
    return s;
}

// ---------------------------------------------------------------------------
// Short code detection
// ---------------------------------------------------------------------------
function looksLikeShortCode(input: string): boolean {
    const digits = input.replace(/\D/g, '');
    return digits.length >= 3 && digits.length <= 6 && !input.startsWith('+');
}

// ---------------------------------------------------------------------------
// Main phone number validation
// ---------------------------------------------------------------------------
function validatePhoneNumber(
    rawInput: string,
    input: InputSchema,
): PhoneValidationResult {
    const now = new Date().toISOString();
    const validationErrors: string[] = [];

    // Handle empty input
    if (!rawInput || rawInput.trim().length === 0) {
        return {
            input: rawInput,
            isValid: false,
            isPossible: false,
            e164: null,
            nationalFormat: null,
            internationalFormat: null,
            rfc3966: null,
            countryCode: null,
            countryCallingCode: null,
            nationalNumber: null,
            extension: null,
            lineType: null,
            carrier: null,
            region: null,
            timezones: [],
            validationErrors: ['EMPTY_INPUT'],
            checkedAt: now,
        };
    }

    // Step 1: Normalize Unicode digits
    let normalized = normalizeUnicodeDigits(rawInput.trim());

    // Step 2: Extract extension
    const { cleaned: withoutExt, extension } = extractExtension(normalized);

    // Step 3: Convert vanity letters
    const converted = convertVanityToDigits(withoutExt);

    // Step 4: Normalize trunk prefix
    const trunkNormalized = normalizeTrunkPrefix(converted);

    // Step 5: Short code detection
    if (looksLikeShortCode(trunkNormalized)) {
        return {
            input: rawInput,
            isValid: true,
            isPossible: true,
            e164: null,
            nationalFormat: trunkNormalized,
            internationalFormat: null,
            rfc3966: null,
            countryCode: null,
            countryCallingCode: null,
            nationalNumber: trunkNormalized.replace(/\D/g, ''),
            extension,
            lineType: 'short_code' as LineType,
            carrier: null,
            region: null,
            timezones: [],
            validationErrors,
            checkedAt: now,
        };
    }

    // Step 6: Flag if country was assumed
    const hasCountryPrefix = trunkNormalized.startsWith('+');
    if (!hasCountryPrefix && input.defaultCountryCode) {
        validationErrors.push('COUNTRY_ASSUMED');
    }

    const defaultCountry = input.defaultCountryCode as CountryCode;

    // Step 7: Parse with libphonenumber
    let parsed: PhoneNumber | null = null;

    try {
        parsed = parsePhoneNumberWithError(trunkNormalized, defaultCountry);
    } catch (err) {
        if (err instanceof ParseError) {
            if (err.message === 'TOO_SHORT' || err.message === 'TOO_LONG' || err.message === 'NOT_A_NUMBER') {
                validationErrors.push('INVALID_LENGTH');
            } else {
                validationErrors.push('PARSE_FAILED');
            }
        } else {
            validationErrors.push('PARSE_FAILED');
        }

        // Attempt lenient fallback parse
        try {
            parsed = parsePhoneNumber(trunkNormalized, defaultCountry);
        } catch {
            // truly failed
        }
    }

    if (!parsed) {
        return {
            input: rawInput,
            isValid: false,
            isPossible: false,
            e164: null,
            nationalFormat: null,
            internationalFormat: null,
            rfc3966: null,
            countryCode: null,
            countryCallingCode: null,
            nationalNumber: null,
            extension,
            lineType: null,
            carrier: null,
            region: null,
            timezones: [],
            validationErrors: validationErrors.length > 0 ? validationErrors : ['PARSE_FAILED'],
            checkedAt: now,
        };
    }

    // Step 8: Validity
    const isPossible = isPossiblePhoneNumber(trunkNormalized, defaultCountry);
    const isValid = input.strictValidation
        ? isValidPhoneNumber(trunkNormalized, defaultCountry)
        : (parsed.isValid() || isPossible);

    if (!isPossible && !validationErrors.includes('INVALID_LENGTH')) {
        validationErrors.push('INVALID_LENGTH');
    }

    // Step 9: Format outputs
    let e164: string | null = null;
    let nationalFormat: string | null = null;
    let internationalFormat: string | null = null;
    let rfc3966: string | null = null;

    try { e164 = parsed.format('E.164'); } catch { /* ignore */ }

    if (input.outputFormat === 'all' || input.outputFormat === 'national') {
        try { nationalFormat = parsed.formatNational(); } catch { /* ignore */ }
    }

    if (input.outputFormat === 'all') {
        try { internationalFormat = parsed.formatInternational(); } catch { /* ignore */ }
        try { rfc3966 = parsed.format('RFC3966'); } catch { /* ignore */ }
    }

    // Step 10: Country info
    const countryCode = parsed.country ?? null;
    const countryCallingCode = parsed.countryCallingCode ? String(parsed.countryCallingCode) : null;
    const nationalNumber = parsed.nationalNumber ? String(parsed.nationalNumber) : null;

    // Step 11: Line type
    let lineType: LineType | null = null;
    if (input.detectLineType) {
        try {
            const typeStr = parsed.getType();
            lineType = mapNumberType(typeStr);
        } catch {
            lineType = 'unknown';
        }
    }

    // Step 12: Carrier (note: libphonenumber-js does not expose carrier lookup;
    // this field will be null with CARRIER_UNAVAILABLE warning for most numbers)
    let carrier: string | null = null;
    if (input.detectCarrier) {
        // Carrier lookup is not available in libphonenumber-js/max JS API.
        // The Java library has this but it is not ported to JavaScript.
        validationErrors.push('CARRIER_UNAVAILABLE');
    }

    // Step 13: Timezones (country-based mapping)
    let timezones: string[] = [];
    if (input.includeTimezone && countryCode) {
        timezones = COUNTRY_TIMEZONES[countryCode] ?? [];
        if (timezones.length === 0) {
            validationErrors.push('GEOCODE_UNAVAILABLE');
        }
    }

    // Step 14: Geocode (country → region name)
    let region: string | null = null;
    if (input.includeGeocode && countryCode) {
        region = COUNTRY_REGIONS[countryCode] ?? null;
        if (!region) {
            validationErrors.push('GEOCODE_UNAVAILABLE');
        }
    }

    return {
        input: rawInput,
        isValid,
        isPossible,
        e164,
        nationalFormat,
        internationalFormat,
        rfc3966,
        countryCode,
        countryCallingCode,
        nationalNumber,
        extension,
        lineType,
        carrier,
        region,
        timezones,
        validationErrors,
        checkedAt: now,
    };
}

// ---------------------------------------------------------------------------
// Concurrency helper
// ---------------------------------------------------------------------------
async function processInBatches<T>(
    items: T[],
    concurrency: number,
    fn: (item: T) => Promise<void>,
): Promise<void> {
    let index = 0;

    async function next(): Promise<void> {
        while (index < items.length) {
            const currentIndex = index++;
            await fn(items[currentIndex]);
        }
    }

    const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
    await Promise.all(workers);
}

// ---------------------------------------------------------------------------
// Main actor entry point
// ---------------------------------------------------------------------------
await Actor.init();

try {
    const rawInput = await Actor.getInput<Partial<InputSchema>>();
    const input: InputSchema = { ...DEFAULT_INPUT, ...rawInput };

    // Validate defaultCountryCode
    if (!input.defaultCountryCode || !/^[A-Za-z]{2}$/.test(input.defaultCountryCode)) {
        throw new Error(`Invalid defaultCountryCode "${input.defaultCountryCode}". Must be ISO 3166-1 alpha-2 (e.g., "US", "GB").`);
    }
    input.defaultCountryCode = input.defaultCountryCode.toUpperCase();

    // Validate input array
    if (!Array.isArray(input.phoneNumbers) || input.phoneNumbers.length === 0) {
        throw new Error('Input "phoneNumbers" must be a non-empty array of phone number strings.');
    }

    if (input.phoneNumbers.length > 100000) {
        throw new Error('BATCH_TOO_LARGE: Input exceeds 100,000 phone numbers. Please split into smaller batches.');
    }

    log.info(`Starting validation of ${input.phoneNumbers.length} phone number(s)`, {
        defaultCountryCode: input.defaultCountryCode,
        detectCarrier: input.detectCarrier,
        detectLineType: input.detectLineType,
        includeTimezone: input.includeTimezone,
        includeGeocode: input.includeGeocode,
        strictValidation: input.strictValidation,
        outputFormat: input.outputFormat,
        onlyValid: input.onlyValid,
        onlyMobile: input.onlyMobile,
        maxConcurrency: input.maxConcurrency,
    });

    const startTime = Date.now();
    let processed = 0;
    let totalValid = 0;
    let totalInvalid = 0;
    let totalErrors = 0;
    let totalParseMs = 0;

    const lineTypeBreakdown = {
        mobile: 0,
        landline: 0,
        voip: 0,
        toll_free: 0,
        premium_rate: 0,
        other: 0,
        unknown: 0,
    };
    const countryBreakdown: Record<string, number> = {};
    const carrierBreakdown: Record<string, number> = {};

    await processInBatches(input.phoneNumbers, input.maxConcurrency, async (phoneNumber) => {
        const parseStart = Date.now();

        try {
            const result = validatePhoneNumber(phoneNumber, input);
            const parseMs = Date.now() - parseStart;
            totalParseMs += parseMs;

            // Skip empty inputs from billing and dataset
            const isEmpty = result.validationErrors.includes('EMPTY_INPUT');
            if (isEmpty) {
                processed++;
                return;
            }

            // Apply output filters
            if (input.onlyValid && !result.isValid) {
                processed++;
                return;
            }
            if (input.onlyMobile && result.lineType !== 'mobile') {
                processed++;
                return;
            }

            await Actor.pushData(result);

            // Charge per number validated (PPE)
            try {
                await Actor.charge({ eventName: 'number-validated', count: 1 });
            } catch {
                // PPE not configured — ignore
            }

            // Update stats
            if (result.isValid) {
                totalValid++;
            } else {
                totalInvalid++;
            }

            // Line type breakdown
            if (result.lineType === 'mobile') lineTypeBreakdown.mobile++;
            else if (result.lineType === 'landline') lineTypeBreakdown.landline++;
            else if (result.lineType === 'voip') lineTypeBreakdown.voip++;
            else if (result.lineType === 'toll_free') lineTypeBreakdown.toll_free++;
            else if (result.lineType === 'premium_rate') lineTypeBreakdown.premium_rate++;
            else if (result.lineType === 'unknown' || result.lineType === null) lineTypeBreakdown.unknown++;
            else lineTypeBreakdown.other++;

            // Country breakdown
            if (result.countryCode) {
                countryBreakdown[result.countryCode] = (countryBreakdown[result.countryCode] ?? 0) + 1;
            }

            // Carrier breakdown (most will be null with libphonenumber-js)
            if (result.carrier) {
                carrierBreakdown[result.carrier] = (carrierBreakdown[result.carrier] ?? 0) + 1;
            }

            processed++;
            if (processed % 100 === 0 || processed === input.phoneNumbers.length) {
                log.info(`Progress: ${processed}/${input.phoneNumbers.length} numbers processed`);
            }
        } catch (err) {
            totalErrors++;
            log.error(`Failed to validate "${phoneNumber}": ${err}`);

            const errorResult: PhoneValidationResult = {
                input: phoneNumber,
                isValid: false,
                isPossible: false,
                e164: null,
                nationalFormat: null,
                internationalFormat: null,
                rfc3966: null,
                countryCode: null,
                countryCallingCode: null,
                nationalNumber: null,
                extension: null,
                lineType: null,
                carrier: null,
                region: null,
                timezones: [],
                validationErrors: ['PARSE_FAILED'],
                checkedAt: new Date().toISOString(),
            };

            await Actor.pushData(errorResult);
            processed++;
        }
    });

    const durationMs = Date.now() - startTime;
    const totalProcessed = totalValid + totalInvalid + totalErrors;
    const validPercentage =
        totalProcessed > 0 ? Math.round((totalValid / totalProcessed) * 10000) / 100 : 0;
    const averageParseMs =
        processed > 0 ? Math.round((totalParseMs / processed) * 100) / 100 : 0;

    const summary: RunSummary = {
        totalProcessed,
        totalValid,
        totalInvalid,
        totalErrors,
        validPercentage,
        lineTypeBreakdown,
        countryBreakdown,
        carrierBreakdown,
        durationMs,
        averageParseMs,
    };

    const kvStore = await Actor.openKeyValueStore();
    await kvStore.setValue('OUTPUT', JSON.stringify(summary), { contentType: 'application/json' });

    log.info('Validation complete.', {
        totalProcessed,
        totalValid,
        totalInvalid,
        totalErrors,
        validPercentage: `${validPercentage}%`,
        durationMs,
        averageParseMs,
    });
} catch (err) {
    log.error(`Actor failed: ${err}`);
    throw err;
} finally {
    await Actor.exit();
}

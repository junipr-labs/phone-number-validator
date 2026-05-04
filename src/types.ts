export interface InputSchema {
    phoneNumbers: string[];
    defaultCountryCode: string;
    detectCarrier: boolean;
    detectLineType: boolean;
    includeTimezone: boolean;
    includeGeocode: boolean;
    strictValidation: boolean;
    outputFormat: 'all' | 'e164' | 'national';
    onlyValid: boolean;
    onlyMobile: boolean;
    maxConcurrency: number;
}

export type LineType =
    | 'mobile'
    | 'landline'
    | 'voip'
    | 'toll_free'
    | 'premium_rate'
    | 'shared_cost'
    | 'personal'
    | 'pager'
    | 'uan'
    | 'emergency'
    | 'short_code'
    | 'unknown';

export interface PhoneValidationResult {
    input: string;
    isValid: boolean;
    isPossible: boolean;
    e164: string | null;
    nationalFormat: string | null;
    internationalFormat: string | null;
    rfc3966: string | null;
    countryCode: string | null;
    countryCallingCode: string | null;
    nationalNumber: string | null;
    extension: string | null;
    lineType: LineType | null;
    carrier: string | null;
    region: string | null;
    timezones: string[];
    validationErrors: string[];
    checkedAt: string;
}

export interface RunSummary {
    totalProcessed: number;
    totalValid: number;
    totalInvalid: number;
    totalErrors: number;
    validPercentage: number;
    lineTypeBreakdown: {
        mobile: number;
        landline: number;
        voip: number;
        toll_free: number;
        premium_rate: number;
        other: number;
        unknown: number;
    };
    countryBreakdown: Record<string, number>;
    carrierBreakdown: Record<string, number>;
    durationMs: number;
    averageParseMs: number;
}

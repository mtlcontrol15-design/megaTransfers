import { parsePhoneNumberFromString } from "libphonenumber-js";

export const formatInternationalPhone = (phone, defaultCountry = "GB") => {
    if (!phone) return "";

    const phoneString = String(phone).trim();
    const normalizedPhone = phoneString.startsWith("00")
        ? `+${phoneString.slice(2)}`
        : phoneString;

    try {
        // First try as an international number
        const internationalPhone = normalizedPhone.startsWith("+")
            ? normalizedPhone
            : `+${normalizedPhone}`;

        const parsedInternational =
            parsePhoneNumberFromString(internationalPhone);

        if (
            parsedInternational &&
            (normalizedPhone.startsWith("+") || parsedInternational.isValid())
        ) {
            return parsedInternational.formatInternational();
        }

        // Fallback to default country for local numbers
        const parsedLocal = parsePhoneNumberFromString(
            phoneString,
            defaultCountry
        );

        if (parsedLocal?.isValid()) {
            return parsedLocal.formatInternational();
        }

        return phoneString;
    } catch (error) {
        return phoneString;
    }
};
import React, { useState, useRef, useEffect, useCallback } from "react";
import { View, Text, TextInput, TouchableOpacity, StatusBar, Platform } from "react-native";
import CountryPicker, { Flag } from "react-native-country-picker-modal";
import {
    parsePhoneNumberFromString,
    getCountryCallingCode,
    getCountries,
    validatePhoneNumberLength,
    AsYouType,
} from "libphonenumber-js";
import Icons from "../../assets/icons";
import { moderateScale, scale, verticalScale } from "react-native-size-matters";

const CustomPhoneInput = ({
    value = "",
    defaultCode = "GB",
    onChangeFormattedText,
    containerStyle,
    textContainerStyle,
    textInputStyle,
    codeTextStyle,
    flagButtonStyle,
    countryButtonStyle,
    colors,
    maxLength = 15,
    editable = true,
}) => {
    const [countryCode, setCountryCode] = useState(defaultCode);
    const [showCountryPicker, setShowCountryPicker] = useState(false);
    const [phoneNumber, setPhoneNumber] = useState("");
    const [country, setCountry] = useState(null);

    const textInputRef = useRef(null);
    const lastEmittedValue = useRef(null);

    const getDefaultCallingCode = (code) => {
        return getCountryCallingCode(code);
    };

    const getCountryForCallingCode = (callingCode) =>
        getCountries().find(
            code => getDefaultCallingCode(code) === callingCode
        );

    const limitPhoneNumber = useCallback((number, code) => {
        const callingCode = getDefaultCallingCode(code);
        const nationalNumberLimit = Math.max(
            0,
            Math.min(maxLength, 15 - callingCode.length)
        );
        let limitedNumber = String(number).replace(/\D/g, "").slice(0, nationalNumberLimit);

        while (
            limitedNumber &&
            validatePhoneNumberLength(limitedNumber, code) === "TOO_LONG"
        ) {
            limitedNumber = limitedNumber.slice(0, -1);
        }

        return limitedNumber;
    }, [maxLength]);

    const emitPhoneNumber = (number, code) => {
        const formattedPhone = number
            ? `+${getDefaultCallingCode(code)}${number}`
            : "";

        lastEmittedValue.current = formattedPhone;
        onChangeFormattedText?.(formattedPhone);
    };

    // Handle manual typing and pasted phone numbers
    const handlePhoneChange = (text) => {
        const trimmedText = text.trim();

        const normalizedText = trimmedText.startsWith("00")
            ? `+${trimmedText.slice(2)}`
            : trimmedText;

        // International number pasted
        if (normalizedText.startsWith("+")) {
            const parsed = parsePhoneNumberFromString(
                normalizedText
            );

            if (parsed) {
                const detectedCountry =
                    parsed.country ||
                    getCountryForCallingCode(parsed.countryCallingCode);

                if (!detectedCountry) return;

                const localNumber = limitPhoneNumber(
                    parsed.nationalNumber,
                    detectedCountry
                );

                // Automatically select matched country
                setCountryCode(detectedCountry);

                setCountry({
                    cca2: detectedCountry,
                    callingCode: [parsed.countryCallingCode],
                });

                setPhoneNumber(localNumber);
                emitPhoneNumber(localNumber, detectedCountry);
            }

            return;
        }

        // Manual phone number entry
        let cleanedText = trimmedText.replace(/\D/g, "");

        if (cleanedText.startsWith("0")) {
            const parsed = parsePhoneNumberFromString(
                cleanedText,
                countryCode
            );

            if (parsed?.isPossible()) {
                cleanedText = String(parsed.nationalNumber);
            }
        }

        const limitedNumber = limitPhoneNumber(cleanedText, countryCode);
        setPhoneNumber(limitedNumber);
        emitPhoneNumber(limitedNumber, countryCode);
    };

    // Handle manual country selection
    const handleSelectCountry = (selectedCountry) => {
        const selectedCode = selectedCountry.cca2;
        const limitedNumber = limitPhoneNumber(phoneNumber, selectedCode);

        setCountryCode(selectedCode);
        setPhoneNumber(limitedNumber);

        setCountry({
            ...selectedCountry,
            callingCode: [
                getDefaultCallingCode(selectedCode),
            ],
        });

        setShowCountryPicker(false);

        emitPhoneNumber(limitedNumber, selectedCode);
    };

    const formatDisplayPhoneNumber = (number) => {
        if (!number) return "";

        const callingCode = getCountryCallingCode(countryCode);

        const formattedNumber = new AsYouType().input(
            `+${callingCode}${number}`
        );

        return formattedNumber
            .replace(`+${callingCode}`, "")
            .trim();
    };

    useEffect(() => {
        if (value === lastEmittedValue.current) return;

        if (!value) {
            setPhoneNumber("");

            setCountryCode(defaultCode);

            setCountry({
                cca2: defaultCode,
                callingCode: [
                    getDefaultCallingCode(defaultCode),
                ],
            });

            return;
        }

        const normalizedValue = String(value)
            .trim()
            .replace(/^00/, "+");

        const parsed = parsePhoneNumberFromString(
            normalizedValue,
            defaultCode
        );

        if (parsed) {
            const detectedCountry = parsed.country || defaultCode;

            setCountryCode(detectedCountry);

            setCountry({
                cca2: detectedCountry,
                callingCode: [parsed.countryCallingCode],
            });

            setPhoneNumber(
                limitPhoneNumber(parsed.nationalNumber, detectedCountry)
            );
        } else {
            setPhoneNumber(
                limitPhoneNumber(
                    normalizedValue,
                    defaultCode
                )
            );
        }
    }, [value, defaultCode, limitPhoneNumber]);

    return (
        <View style={containerStyle}>
            <View
                style={[
                    {
                        flexDirection: "row",
                        alignItems: "center",
                        backgroundColor: "#fff",
                    },
                    textContainerStyle,
                ]}
            >
                {/* Country Picker Button */}
                <TouchableOpacity
                    disabled={!editable}
                    activeOpacity={editable ? 0.7 : 1}
                    onPress={() => {
                        if (!editable) {
                            return;
                        }

                        setShowCountryPicker(true);
                    }}
                    style={[
                        {
                            flexDirection: "row",
                            alignItems: "center",
                            paddingHorizontal: scale(10),
                            borderRightWidth: 1,
                            borderRightColor: "#d1d5db",
                            paddingVertical: verticalScale(1),
                        },
                        flagButtonStyle,
                    ]}
                >
                    <Flag
                        countryCode={countryCode}
                        withEmoji={false}
                        withFlagButton
                        flagSize={moderateScale(20)}
                    />

                    <Text
                        style={[
                            {
                                fontSize: moderateScale(14),
                                color: "#111827",
                                fontWeight: "600",
                            },
                            codeTextStyle,
                        ]}
                    >
                        {country?.callingCode?.[0] ? `+${country?.callingCode?.[0]}` : `+${getDefaultCallingCode(countryCode)}`}
                    </Text>

                    {editable && (
                        <Icons.ChevronDown
                            size={16}
                            color="#666"
                            style={{ marginLeft: scale(4) }}
                        />
                    )}
                </TouchableOpacity>

                {/* Phone Number Input */}
                <TextInput
                    ref={textInputRef}
                    style={[
                        {
                            flex: 1,
                            marginLeft: scale(10),
                            fontSize: moderateScale(15),
                            color: "#111827",
                            paddingVertical: verticalScale(8),
                        },
                        textInputStyle,
                    ]}
                    value={formatDisplayPhoneNumber(phoneNumber)}
                    onChangeText={handlePhoneChange}
                    placeholder="Enter phone number"
                    placeholderTextColor="#d1d5db"
                    keyboardType="phone-pad"
                    editable={editable}
                    pointerEvents={editable ? "auto" : "none"}
                />
            </View>
            {editable && (
                <CountryPicker
                    visible={showCountryPicker}
                    withFilter
                    withCallingCode
                    withAlphaFilter
                    countryCode={countryCode}
                    onClose={() =>
                        setShowCountryPicker(false)
                    }
                    renderFlagButton={() => null}
                    onSelect={handleSelectCountry}

                    modalProps={{
                        statusBarTranslucent: false,
                    }}

                    renderCountryFilter={props => (
                        <View
                            style={{
                                paddingTop:
                                    Platform.OS === "android"
                                        ? StatusBar.currentHeight || 24
                                        : 0,
                                paddingHorizontal: 16,
                                backgroundColor: "#fff",
                            }}
                        >
                            <TextInput
                                {...props}
                                placeholder="Enter country name"
                                placeholderTextColor="#9CA3AF"
                                style={{
                                    height: 50,
                                    fontSize: moderateScale(16),
                                    color: "#111827",
                                    borderBottomWidth: 1,
                                    borderBottomColor: "#E5E7EB",
                                }}
                            />
                        </View>
                    )}

                    theme={{
                        primaryColor:
                            colors?.primary || "#6366f1",
                        backgroundColor: "#fff",
                        fontSize: moderateScale(16),
                    }}
                />
            )}
        </View>
    );
};

export default CustomPhoneInput;
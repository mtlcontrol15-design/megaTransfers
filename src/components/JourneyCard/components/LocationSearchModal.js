import React, { useEffect, useMemo, useRef, useState } from "react";
import { Modal, View, Text, TouchableOpacity, TextInput, ScrollView, ActivityIndicator, Alert } from "react-native";
import Icons from "../../../assets/icons";
import apiClient from "../../../services/authenticatedClient";
import { EndPoints } from "../../../services/EndPoints";


const EMPTY_ADDRESSES = [];
const COUNTRY_CODES = {
    "United Kingdom": "gb",
    "United States": "us",
    "Pakistan": "pk",
    "Canada": "ca",
    "Australia": "au",
    "United Arab Emirates": "ae",
    "Germany": "de",
    "France": "fr",
    "Ireland": "ie",
};

const isAirportLocation = (...values) => values.some(value =>
    (Array.isArray(value) ? value : [value]).some(part =>
        typeof part === "string" && /(?:^|[^a-z])(?:airport|terminal)(?=$|[^a-z])/i.test(part)));

const LocationSearchModal = ({ visible, onClose, searchText, setSearchText, onSelect, field, colors, apiKey, oldAddresses = EMPTY_ADDRESSES, oldAddressesOnly = false, selectedCompanyId, systemSettings, }) => {

    const [suggestions, setSuggestions] = useState([]);
    const [loading, setLoading] = useState(false);
    const [selecting, setSelecting] = useState(false);
    const [error, setError] = useState("");
    const requestId = useRef(0);
    const sessionToken = useRef(null);
    const searchAbort = useRef(null);
    const GOOGLE_PLACES_URL = "https://places.googleapis.com/v1/places";

    // Start a fresh Google session when the search modal opens.
    const newSessionToken = () =>
        "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, char => {
            const r = Math.floor(Math.random() * 16);
            return (char === "x" ? r : (r & 3) | 8).toString(16);
        });

    useEffect(() => {
        if (visible) {
            sessionToken.current = newSessionToken();
            setError("");
        } else {
            requestId.current += 1;
            searchAbort.current?.abort();
            setSuggestions([]);
            setLoading(false);
            setSelecting(false);
        }
        return () => searchAbort.current?.abort();
    }, [visible]);

    const getCoordinates = (raw) => {
        const loc = raw?.location || raw?.coordinates ||
            raw?.pickupCoordinates || raw?.dropoffCoordinates || raw;
            // console.log('=======getCoordinates is here', loc);
        if (!loc) return null;
        const lat = Number(loc.lat ?? loc.latitude);
        const lng = Number(loc.lng ?? loc.longitude ?? loc.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        // Keep the common lat/lng keys used for routing, with aliases for RN maps.
        return { lat, lng, latitude: lat, longitude: lng };
    };

    // console.log('======getCoordinates is here', getCoordinates);

    const oldAddressItems = useMemo(() => (oldAddresses || []).map((address, idx) => {
        const description = typeof address === "string" ? address :
            address?.label || address?.value || address?.formatted_address ||
            address?.description || address?.name || address?.address ||
            address?.suggestion || address?.text || address?.pickup ||
            address?.dropoff || "";
        return {
            id: `old-${idx}-${description}`,
            description,
            coordinates: getCoordinates(address),
            isAirport: isAirportLocation(address?.source, description),
            city: address?.city || "",
            state: address?.state || "",
            postcode: address?.postcode || "",
            saved: true,
        };
    }).filter(item => item.description &&
        (!searchText?.trim() || item.description.toLowerCase().includes(searchText.trim().toLowerCase()))), [oldAddresses, searchText]);

    const allowedCountries = useMemo(() => (
        systemSettings?.operatingCountries || []
    )
        .map(country => COUNTRY_CODES[country] || country.toLowerCase())
        .filter(code => /^[a-z]{2}$/.test(code))
        .slice(0, 15), [systemSettings?.operatingCountries]);

    useEffect(() => {
        if (!visible || oldAddressesOnly || searchText.trim().length < 5) {
            requestId.current += 1;
            searchAbort.current?.abort();
            setSuggestions([]);
            setLoading(false);
            setError("");
            return;
        }

        const id = ++requestId.current;
        const controller = new AbortController();
        searchAbort.current?.abort();
        searchAbort.current = controller;
        setLoading(false);
        setError("");
        const timeout = setTimeout(async () => {
            try {
                setLoading(true);
                let customAddressError = null;
                let customAddressItems = [];

                try {
                    const response = await apiClient.get(EndPoints.getCustomAddresses, {
                        params: { input: searchText.trim() },
                        signal: controller.signal,
                    });
                    if (id !== requestId.current) return;

                    const payload = response.data;
                    const addressResults = [
                        payload,
                        payload?.data,
                        payload?.suggestions,
                        payload?.results,
                        payload?.addresses,
                        payload?.predictions,
                        payload?.data?.suggestions,
                        payload?.data?.results,
                        payload?.data?.addresses,
                        payload?.data?.predictions,
                        payload?.data?.data,
                    ].find(Array.isArray);
                    const items = addressResults ||
                        (typeof payload === "string" ? [payload] :
                            payload && typeof payload === "object" ? [payload] : []);

                    customAddressItems = items.map((address, index) => {
                        const place = address?.placePrediction || address?.place || address;
                        const description = typeof address === "string" ? address :
                            address?.label || address?.value || address?.formatted_address ||
                            address?.formattedAddress || address?.description || address?.name ||
                            address?.address || address?.suggestion || place?.text?.text ||
                            address?.text || "";
                        if (typeof description !== "string" || !description) return null;

                        return {
                            id: `custom-${address?.id || place?.placeId || address?.placeId || index}-${description}`,
                            placeId: place?.placeId || address?.placeId || address?.place_id,
                            description,
                            coordinates: getCoordinates(address),
                            isAirport: isAirportLocation(address?.source, address?.types, place?.types, description),
                            city: address?.city || "",
                            state: address?.state || "",
                            postcode: address?.postcode || address?.postalCode || "",
                            source: "custom",
                        };
                    }).filter(Boolean);
                } catch (e) {
                    if (id !== requestId.current || e?.name === "AbortError" || e?.code === "ERR_CANCELED") return;
                    customAddressError = e;
                }

                if (id !== requestId.current) return;
                if (customAddressItems.length) {
                    setSuggestions(customAddressItems);
                    return;
                }

                if (oldAddressItems.length) {
                    setSuggestions(oldAddressItems.map(item => ({ ...item, source: "saved" })));
                    return;
                }

                if (!apiKey) {
                    const message = "Google Maps API key is missing.";
                    setError(customAddressError ? `${message} ${customAddressError.message}` : message);
                    return;
                }

                const response = await fetch(`${GOOGLE_PLACES_URL}:autocomplete`, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "X-Goog-Api-Key": apiKey,
                        "X-Goog-FieldMask": "suggestions.placePrediction.placeId,suggestions.placePrediction.text,suggestions.placePrediction.types",
                    },
                    body: JSON.stringify({
                        input: searchText.trim(),
                        sessionToken: sessionToken.current,

                        ...(allowedCountries.length > 0 && {
                            includedRegionCodes: allowedCountries,
                        }),
                    }),
                    signal: controller.signal,
                });
                // console.log('========response is here', response);
                const data = await response.json();
                // console.log('========data is here', data);
                if (!response.ok) throw new Error(data?.error?.message || "Google address search failed.");
                if (id !== requestId.current) return;
                setSuggestions((data.suggestions || []).filter(s => s.placePrediction?.placeId).map(s => {
                    const place = s.placePrediction;
                    return {
                        id: place.placeId,
                        placeId: place.placeId,
                        description: place.text?.text || "",
                        source: "google",
                        isAirport: isAirportLocation(place.types, place.text?.text),
                    };
                }));
            } catch (e) {
                if (id !== requestId.current || e?.name === "AbortError") return;
                setSuggestions([]);
                setError(e.message || "Unable to search addresses.");
            } finally {
                if (id === requestId.current) setLoading(false);
            }
        }, 750);

        return () => { clearTimeout(timeout); controller.abort(); };
    }, [visible, searchText, oldAddressesOnly, apiKey, oldAddressItems, allowedCountries]);

    const displayedSuggestions = oldAddressesOnly ? oldAddressItems : suggestions;
    const hasGoogleSuggestions = suggestions.some(item => item.source === "google");

    const handleClose = () => {
        requestId.current += 1;
        searchAbort.current?.abort();
        setSearchText("");
        setSuggestions([]);
        setLoading(false);
        setError("");
        onClose?.();
    };

    const handleSelect = async (item) => {
        if (selecting) return;
        setSelecting(true);
        setError("");
        try {
            let coordinates = getCoordinates(item.coordinates);
            let description = item.description;
            let isAirport = item.isAirport;
            let city = item.city || "";
            let state = item.state || "";
            let postcode = item.postcode || "";

            if (!coordinates) {
                if (!apiKey) throw new Error("Google Maps API key is missing.");
                let data;
                if (item.placeId) {
                    // Complete the Autocomplete session with Place Details (New).
                    const url = `${GOOGLE_PLACES_URL}/${encodeURIComponent(item.placeId)}?sessionToken=${encodeURIComponent(sessionToken.current)}`;
                    const response = await fetch(url, {
                        headers: {
                            "X-Goog-Api-Key": apiKey,
                            "X-Goog-FieldMask": "formattedAddress,location,types,addressComponents",
                        },
                    });
                    data = await response.json();
                    // console.log('========coordinates data is here', data);
                    if (!response.ok) throw new Error(data?.error?.message || "Could not load location details.");
                } else {
                    // Some saved addresses contain text only; resolve their coordinates.
                    const response = await fetch(`${GOOGLE_PLACES_URL}:searchText`, {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                            "X-Goog-Api-Key": apiKey,
                            "X-Goog-FieldMask": "places.formattedAddress,places.location,places.types,places.addressComponents",
                        },
                        body: JSON.stringify({ textQuery: description, maxResultCount: 1 }),
                    });
                    const result = await response.json();
                    if (!response.ok) throw new Error(result?.error?.message || "Could not resolve saved address.");
                    data = result.places?.[0];
                }
                coordinates = getCoordinates(data?.location);
                if (!coordinates) throw new Error("No latitude/longitude found for this address.");
                description = data.formattedAddress || description;
                isAirport = isAirport || isAirportLocation(data.types, description);
                for (const part of data.addressComponents || []) {
                    if (part.types?.includes("postal_town") || part.types?.includes("locality")) city = part.longText || city;
                    if (part.types?.includes("administrative_area_level_1")) state = part.longText || state;
                    if (part.types?.includes("postal_code")) postcode = part.longText || postcode;
                }
            }

            onSelect({ description, coordinates, isAirport, city, state, postcode });
            setSearchText("");
            setSuggestions([]);
        } catch (e) {
            setError(e.message || "Could not select this address.");
            Alert.alert("Location Error", e.message || "Could not select this address.");
        } finally {
            setSelecting(false);
        }
    };

    return (
        <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose}>
            <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" }}>

                <View style={{
                    height: "85%",
                    backgroundColor: colors.bg,
                    borderTopLeftRadius: 24,
                    borderTopRightRadius: 24,
                }}>
                    <View style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        padding: 16,
                        borderBottomWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors?.primary,
                        borderTopLeftRadius: 24,
                        borderTopRightRadius: 24,
                    }}>
                        <Text style={{ fontSize: 18, fontWeight: "700", color: 'white' }}>
                            {field?.field === "pickup" ? "Pickup Location" : field?.field === "dropoff" ? "Dropoff Location" : "Search Address"}
                        </Text>

                        <TouchableOpacity onPress={handleClose}>
                            <Icons.X size={24} color={'white'} />
                        </TouchableOpacity>
                    </View>
                    <View style={{ padding: 16 }}>
                        <View style={{
                            flexDirection: "row",
                            alignItems: 'center',
                            borderWidth: 1,
                            borderColor: colors.border,
                            borderRadius: 10,
                            padding: 10
                        }}>
                            <Icons.Search size={18} color={colors.placeholder} />

                            <TextInput
                                value={searchText}
                                onChangeText={text => {
                                    setSearchText(text);
                                    if (!text.trim()) {
                                        setSuggestions([]);
                                    }
                                }}
                                placeholder="Search address"
                                placeholderTextColor={colors.gray300}
                                style={{ flex: 1, marginLeft: 8, color: colors.text }}
                            />

                            {loading || selecting ? (
                                <ActivityIndicator
                                    size="small"
                                    color={colors?.primary}
                                />
                            ) : searchText?.trim() ? (
                                <TouchableOpacity
                                    activeOpacity={0.7}
                                    onPress={() => {
                                        setSearchText("");
                                        setSuggestions([]);
                                        setLoading(false);
                                    }}
                                >
                                    <Icons.X
                                        size={18}
                                        color={colors?.placeholder}
                                    />
                                </TouchableOpacity>
                            ) : null}
                        </View>
                    </View>
                    <ScrollView style={{ paddingHorizontal: 16 }}>
                        {!!error && <Text style={{ color: colors?.error || "red", marginBottom: 12 }}>{error}</Text>}
                        {oldAddressesOnly && oldAddressItems.length > 0 && (
                            <View style={{ marginBottom: 12 }}>
                                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text, marginBottom: 8 }}>
                                    Suggested Addresses
                                </Text>
                                {oldAddressItems.map((item) => (
                                    <TouchableOpacity
                                        key={item.id}
                                        onPress={() => handleSelect(item)}
                                        disabled={selecting}
                                        style={{
                                            paddingVertical: 16,
                                            borderBottomWidth: 1,
                                            borderColor: colors.border
                                        }}
                                    >
                                        <Text style={{ fontSize: 15, color: colors.text }}>
                                            {item.description}
                                        </Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        )}

                        {!oldAddressesOnly && displayedSuggestions.map((item) => (
                            <TouchableOpacity
                                key={item.id}
                                onPress={() => handleSelect(item)}
                                disabled={selecting}
                                style={{
                                    paddingVertical: 16,
                                    borderBottomWidth: 1,
                                    borderColor: colors.border
                                }}
                            >
                                <Text style={{ fontSize: 15, color: colors.text }}>
                                    {item.description}
                                </Text>
                            </TouchableOpacity>
                        ))}

                        {!loading && oldAddressesOnly && !oldAddressItems.length && (
                            <View style={{ paddingVertical: 24 }}>
                                <Text style={{ color: colors.text, textAlign: 'center' }}>
                                    No saved addresses match your search.
                                </Text>
                            </View>
                        )}

                        {!loading && !error && !oldAddressesOnly && !suggestions.length && (
                            <View style={{ paddingVertical: 24 }}>
                                <Text style={{ color: colors.text, textAlign: 'center' }}>
                                    {searchText.trim().length < 5
                                        ? "Type at least 5 characters to search."
                                        : "No addresses match your search."}
                                </Text>
                            </View>
                        )}
                        {!oldAddressesOnly && hasGoogleSuggestions && (
                            <Text style={{ textAlign: "center", fontSize: 12, color: colors.placeholder, marginVertical: 16 }}>Powered by Google</Text>
                        )}
                    </ScrollView>

                </View>
            </View>
        </Modal>
    );
};

export default LocationSearchModal;
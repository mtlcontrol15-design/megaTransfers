
import { useEffect, useState, useRef } from "react";
import { View, Text, TextInput, TouchableOpacity, ScrollView, RefreshControl, Modal, Alert } from "react-native";

import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import { useSelector } from "react-redux";
import timezone from "dayjs/plugin/timezone";
import { WebView } from "react-native-webview";
import { useStripe } from "@stripe/stripe-react-native";
import { useTheme, useNavigation } from "@react-navigation/native";

import { Formik } from "formik";
import getStyles from "./style";
import Icons from "../../assets/icons";
import toastUtils from "../../utils/Toast/toast";
import LoaderModal from "../../utils/loaderModal";
import { EndPoints } from "../../services/EndPoints";
import queryHandler from "../../services/queries/queryHandler";
import JourneyCard from "../../components/JourneyCard/JourneyCard";
import CustomerInfo from "../../components/CustomerInfo/CustomerInfo";
import { validationNewBookingSchema } from "../../utils/validationUtils";
import { mutationHandler } from "../../services/mutations/mutationHandler";
import ReturnJourneyModal from "../../components/ReturnJourneyModal/ReturnJourneyModal";
import VehicleSelection from "../../components/JourneyCard/components/VehicleSelection/VehicleSelection";
import { KeyboardAwareScrollView } from "react-native-keyboard-aware-scroll-view";


const formatCoordinates = coordinates => {
  const lat = coordinates?.latitude ?? coordinates?.lat;
  const lng = coordinates?.longitude ?? coordinates?.lng;
  return lat != null && lng != null ? `${lat},${lng}` : "";
};

dayjs.extend(utc);
dayjs.extend(timezone);



const validateAdvanceBooking = (
  journey,
  settings,
  journeyLabel = "Pickup"
) => {
  const advanceBooking = settings?.advanceBookingMin;
  const timeZone = settings?.timezone || "Europe/London";

  if (!advanceBooking) {
    return "Booking settings are not available. Please try again.";
  }

  const value = Number(advanceBooking.value);
  const unit = String(advanceBooking.unit || "").toLowerCase();

  const unitMilliseconds = {
    minutes: 60 * 1000,
    minute: 60 * 1000,
    hours: 60 * 60 * 1000,
    hour: 60 * 60 * 1000,
    days: 24 * 60 * 60 * 1000,
    day: 24 * 60 * 60 * 1000,
    weeks: 7 * 24 * 60 * 60 * 1000,
    week: 7 * 24 * 60 * 60 * 1000,
  };

  if (
    !Number.isFinite(value) ||
    value < 0 ||
    !unitMilliseconds[unit]
  ) {
    return "Invalid advance booking settings.";
  }

  const date = String(journey?.date || "").slice(0, 10);
  const hour = String(journey?.hour ?? "").padStart(2, "0");
  const minute = String(journey?.minute ?? "").padStart(2, "0");

  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !/^\d{2}$/.test(hour) ||
    !/^\d{2}$/.test(minute) ||
    Number(hour) > 23 ||
    Number(minute) > 59
  ) {
    return `Please select a valid ${journeyLabel.toLowerCase()} date and time.`;
  }

  try {
    const selectedString = `${date} ${hour}:${minute}`;

    const pickupTime = dayjs.tz(
      selectedString,
      "YYYY-MM-DD HH:mm",
      timeZone
    );

    // Reject invalid or normalized local dates/times.
    if (
      !pickupTime.isValid() ||
      pickupTime.format("YYYY-MM-DD HH:mm") !== selectedString
    ) {
      return `Please select a valid ${journeyLabel.toLowerCase()} date and time.`;
    }

    const minimumTime =
      Date.now() + value * unitMilliseconds[unit];

    if (pickupTime.valueOf() <= minimumTime) {
      const readableUnit =
        value === 1 ? unit.replace(/s$/, "") : unit;

      return (
        `${journeyLabel} must be more than ` +
        `${value} ${readableUnit} from now. ` +
        "Please select a later date or time."
      );
    }

    return null;
  } catch (error) {
    console.log("Advance booking validation error:", error);
    return "Unable to validate the pickup time. Please try again.";
  }
};



const NewBookingScreen = ({ route }) => {
  const { colors } = useTheme();
  const styles = getStyles(colors);
  const navigation = useNavigation();

  const mode = route?.params?.mode || "create";
  const booking = route?.params?.booking || null;

  const [bookingMode, setBookingMode] = useState("Transfer");
  const [tripDistance, setTripDistance] = useState(0);
  const [returnTripDistance, setReturnTripDistance] = useState(0);
  const [isReturnJourney, setIsReturnJourney] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [routeLegs, setRouteLegs] = useState([]);
  const [returnRouteLegs, setReturnRouteLegs] = useState([]);
  const [showReturnJourneyModal, setShowReturnJourneyModal] = useState(false);
  const [hourlyWarning, setHourlyWarning] = useState("");
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState("");
  const [driverTip, setDriverTip] = useState("");
  const [selectedVoucherCode, setSelectedVoucherCode] = useState("");
  const [isVoucherApplied, setIsVoucherApplied] = useState(false);
  const [showPaymentMethods, setShowPaymentMethods] = useState(false);
  const [distanceText, setDistanceText] = useState("");
  const [durationText, setDurationText] = useState("");
  const [showPaypalWebView, setShowPaypalWebView] = useState(false);
  const [paypalApprovalUrl, setPaypalApprovalUrl] = useState("");
  const [paypalOrderID, setPaypalOrderID] = useState("");
  const paypalResolveRef = useRef(null);

  const [returnDistanceText, setReturnDistanceText] = useState("");
  const [returnDurationText, setReturnDurationText] = useState("");

  const [passengerDetails, setPassengerDetails] = useState({
    name: "",
    email: "",
    phone: "",
    fullPhone: ""
  });

  const [journeyData, setJourneyData] = useState({
    pickup: "",
    pickupCoords: null,
    pickupDoorNumber: "",
    oldAddress: "",
    oldAddressCoords: null,

    dropoffs: [""],
    dropoffCoords: [null],
    dropoffDoorNumbers: [""],
    dropoffTerminals: [""],
    dropoffIsAirportList: [false],

    pickupIsAirport: false,
    dropoffIsAirport: false,

    date: "",
    hour: "",
    minute: "",
    notes: "",
    flightNumber: "",
    arrivefrom: "",
    pickmeAfter: "",
    terminal: "",
  });

  // console.log('=====journey data is here', journeyData);

  // console.log('route distance is here', tripDistance);

  // console.log('selected payment method is here', selectedPaymentMethod);

  // console.log('booking is here', booking);



  const [returnJourneyData, setReturnJourneyData] = useState({
    pickup: "",
    pickupCoords: null,
    pickupDoorNumber: "",

    dropoffs: [""],
    dropoffCoords: [null],
    dropoffDoorNumbers: [""],
    dropoffTerminals: [""],
    dropoffIsAirportList: [false],

    pickupIsAirport: false,
    dropoffIsAirport: false,

    date: "",
    hour: "",
    minute: "",
    notes: "",
    flightNumber: "",
    arrivefrom: "",
    pickmeAfter: "",
    terminal: ""
  });

  const [selectedVehicle, setSelectedVehicle] = useState(null);

  const [vehicleExtras, setVehicleExtras] = useState({});

  const [selectedHourly, setSelectedHourly] = useState(null);
  const [fare, setFare] = useState(0);
  const [returnFare, setReturnFare] = useState(0);
  const appliedVoucher = useRef(null);

  const { user } = useSelector(state => state?.userReducer)

  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  const formikRef = useRef();

  // console.log('======user is here',user);
  // console.log('======selected hour is here', selectedHourly);
  // console.log('======selected vehicle is here', selectedVehicle);
  // console.log('=======fare is here', fare);
  // console.log('=======route booking is here', booking);
  // console.log('voucher applied is here', isVoucherApplied);


  const companyId = user?.companyId;

  // console.log('=======companyId is here', companyId);

  const isCorporate = user?.role === "corporate";
  const isSocialProvider = user?.provider === "google" || user?.provider === "apple";

  // console.log('=========isCorporate is here', isCorporate);

  const TABS = ["Transfer", "Hourly"];

  const symbol = "£";

  const { mutate: getDistance } = mutationHandler(
    EndPoints.getDistance,
    null,
    () => {
      // Each segment response is handled by calculateMultiStopDistance().
      // Combined distance, duration, and route legs are set in useEffect.
    },
    (err) => {
      console.log("Distance API error:", err);
    },
    "get"
  );

  const { mutate: getReturnDistance } = mutationHandler(
    EndPoints.getDistance,
    null,
    () => {
      // Each segment response is handled by calculateMultiStopDistance().
      // Combined return distance, duration, and route legs are set in useEffect.
    },
    (err) => {
      console.log("Return Distance API error:", err);
    },
    "get"
  );


  const { mutate, isPending } = mutationHandler(
    EndPoints.creatNewBooking,
    null,
    (res) => {
      // console.log("SUCCESS:", res);
    },
    (err) => {
      console.log("ERROR:", err);
    },
    "post"
  );
  const { mutate: updateBookingMutate, isPending: updateBookingPending } = mutationHandler(
    `${EndPoints.updateBooking}/${booking?._id}`,
    null,
    (res) => {
      console.log("SUCCESS:", res);
    },
    (err) => {
      console.log("ERROR:", err);
    },
    "put"
  );

  const { mutate: payMutate, isPending: paymentIsPending } = mutationHandler(
    EndPoints.stripePay,
    null,
    (res) => {
      console.log("payment response:", res);
    },
    (err) => {
      console.log("payment error:", err);
    },
    "post"
  );
  const { mutate: createOrderMutate, isPending: createOrderPending } = mutationHandler(
    EndPoints.createOrder,
    null,
    (res) => {
      console.log("create order response:", res);
    },
    (err) => {
      console.log("create order error:", err);
    },
    "post"
  );
  const { mutate: captureOrderMutate, isPending: captureOrderPending } = mutationHandler(
    EndPoints.captureOrder,
    null,
    (res) => {
      console.log("capture response:", res);
    },
    (err) => {
      console.log("capture error:", err);
    },
    "post"
  );



  const { data, error, status, isFetching, refetch } = queryHandler(EndPoints.getVehicle);
  // console.log('======== vehicle data is here', data);
  const { data: postCodePriceData, error: postCodePriceError, status: postCodePriceStatus, isFetching: postCodePriceIsFetching, refetch: postCodePriceRefetch } = queryHandler(`${EndPoints.pricePostCode}?companyId=${companyId}`);
  // console.log('======== post code price data is here', postCodePriceData);
  const { data: hourlyResponse, error: hourlyError, status: hourlyStatus, isFetching: hourlyIsFetching, refetch: hourlyRefetch } = queryHandler(`${EndPoints.priceHourly}?companyId=${companyId}`);
  // console.log('======== hourly price data is here', hourlyData);
  const { data: generalResponse, error: generalError, status: generalStatus, isFetching: generalIsFetching, refetch: generalRefetch } = queryHandler(`${EndPoints.priceGeneral}?companyId=${companyId}`);
  // console.log('======== general price data is here', generalResponse);
  const { data: fixedResponse, error: fixedError, status: fixedStatus, isFetching: fixedIsFetching, refetch: fixedRefetch } = queryHandler(`${EndPoints.fixedPrice}?companyId=${companyId}`);
  // console.log('========fixed price data is here', fixedResponse);
  const { data: paymentMethodsData, error: paymentMethodsError, status: paymentMethodsStatus, isFetching: paymentMethodsIsFetching, refetch: paymentMethodsRefetch } = queryHandler(`${EndPoints.getPaymentMthods}/${companyId}`);
  const { data: vouchersResponse, refetch: vouchersRefetch } = queryHandler(
    EndPoints.getVouchers
  );

  // console.log('========vouchers data is here', vouchersResponse);

  const { data: discountSurchargeResponse, refetch: discountSurchargeRefetch } = queryHandler(
    `${EndPoints.getDiscountSurcharge}?companyId=${companyId}`
  );
  // console.log('========payment methods data is here', paymentMethodsData);
  const { data: suggestionsData } = queryHandler(
    `${EndPoints.getSuggestions}?companyId=${user?.companyId}&createdBy=${user?.companyId}`
  );

  // console.log('========suggestions data is here', suggestionsData);

  const { data: settingData, error: settingDataError, status: settingDataStatus, isFetching: settingDataIsFetching, refetch: settingDataRefetch } = queryHandler(`${EndPoints.systemDetailsAPI}/${companyId}`);

  // console.log('========system settings data is here', settingData);


  const savedAddressSuggestions = [
    suggestionsData,
    suggestionsData?.suggestions,
    suggestionsData?.data?.suggestions,
    suggestionsData?.data?.data,
    suggestionsData?.data,
  ].find(Array.isArray) || [];

  const vouchers = Array.isArray(vouchersResponse)
    ? vouchersResponse
    : vouchersResponse?.data || [];

  const discountSurchargeData = Array.isArray(discountSurchargeResponse)
    ? discountSurchargeResponse
    : discountSurchargeResponse?.data || [];

  const generalData =
    generalResponse?.data &&
      typeof generalResponse.data === "object"
      ? generalResponse.data
      : generalResponse || {};

  const postcodePrices = Array.isArray(postCodePriceData)
    ? postCodePriceData
    : postCodePriceData?.data || [];

  const hourlyData = Array.isArray(hourlyResponse)
    ? hourlyResponse
    : hourlyResponse?.data || [];

  const fixedData = Array.isArray(fixedResponse)
    ? fixedResponse
    : fixedResponse?.data || [];

  // console.log('======== suggestions data is here', suggestionsData);


  const handleRefresh = async () => {
    try {
      setRefreshing(true);

      await Promise.all([
        refetch(),
        postCodePriceRefetch(),
        hourlyRefetch(),
        generalRefetch(),
        fixedRefetch(),
        vouchersRefetch(),
        discountSurchargeRefetch()
      ]);

    } catch (error) {
      console.log("Refresh error:", error);
    } finally {
      setRefreshing(false);
    }
  };

  const extractPostcode = (address, prices = postcodePrices) => {
    if (!address) return "";

    const upperAddress = address.toUpperCase();

    const availableCodes = [];

    prices?.forEach((item) => {
      if (item?.pickup) availableCodes.push(item.pickup.toUpperCase());
      if (item?.dropoff) availableCodes.push(item.dropoff.toUpperCase());
    });

    const uniqueCodes = [...new Set(availableCodes)].sort(
      (a, b) => b.length - a.length
    );

    const matched = uniqueCodes.find((code) =>
      upperAddress.includes(code)
    );

    return matched || "";
  };


  const enabledPaymentMethods =
    paymentMethodsData?.data?.paymentOptions?.filter(
      item => item?.isEnabled
    ) || [];

  const isVoucherAvailable = voucher => {
    const now = new Date();
    return (
      voucher?.status?.toLowerCase() === "active" &&
      now >= new Date(voucher.validFrom) &&
      now <= new Date(voucher.validTo) &&
      Number(voucher.used || 0) < Number(voucher.quantity || 0)
    );
  };

  const calculateExtrasFare = () =>
    (generalData?.extrasPricing || []).reduce(
      (total, item) => total + Number(item?.value || 0),
      0
    );

  const applyVoucherDiscount = total => {
    const voucher = appliedVoucher.current;
    if (!voucher || !isVoucherAvailable(voucher)) return total;

    const discount =
      String(voucher.discountType || "").toLowerCase() === "percentage"
        ? total * (Number(voucher.discountValue || 0) / 100)
        : Number(voucher.discountValue || 0);
    return Math.max(total - discount, 0);
  };

  const formatDate = (isoDate) => {
    if (!isoDate) return "";

    const d = new Date(isoDate);

    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
  };

  const formatPhone = (phone) => {
    if (!phone) return "";

    return phone.replace(/^\+44/, "");
  };

  const getCoordinatePair = (coordinates) => ({
    lat: coordinates?.latitude ?? coordinates?.lat ?? null,
    lng: coordinates?.longitude ?? coordinates?.lng ?? null,
  });

  const isAirportLocation = (address = "", terminal = "") => {
    return !!terminal || /airport|terminal/i.test(address || "");
  };

  const getJourneyDropoffRows = (activeJourney = {}) => {
    const rows = [
      {
        address: activeJourney?.dropoff,
        coordinates: activeJourney?.dropoffCoordinates,
        doorNumber: activeJourney?.dropoffDoorNumber0,
        terminal: activeJourney?.dropoff_terminal_0,
      },
      {
        address: activeJourney?.additionalDropoff1,
        coordinates: activeJourney?.additionalDropoff1Coordinates,
        doorNumber: activeJourney?.dropoffDoorNumber1,
        terminal: activeJourney?.dropoff_terminal_1,
      },
      {
        address: activeJourney?.additionalDropoff2,
        coordinates: activeJourney?.additionalDropoff2Coordinates,
        doorNumber: activeJourney?.dropoffDoorNumber2,
        terminal: activeJourney?.dropoff_terminal_2,
      },
      {
        address: activeJourney?.additionalDropoff3,
        coordinates: activeJourney?.additionalDropoff3Coordinates,
        doorNumber: activeJourney?.dropoffDoorNumber3,
        terminal: activeJourney?.dropoff_terminal_3,
      },
      {
        address: activeJourney?.additionalDropoff4,
        coordinates: activeJourney?.additionalDropoff4Coordinates,
        doorNumber: activeJourney?.dropoffDoorNumber4,
        terminal: activeJourney?.dropoff_terminal_4,
      },
    ].filter(row => !!row.address);

    return rows.length ? rows : [{ address: "", coordinates: null, doorNumber: "", terminal: "" }];
  };

  const buildJourneyState = (activeJourney = {}) => {
    const dropoffRows = getJourneyDropoffRows(activeJourney);
    const dropoffIsAirportList = dropoffRows.map(row =>
      isAirportLocation(row.address, row.terminal)
    );

    return {
      pickup: activeJourney?.pickup || "",
      pickupCoords: getCoordinatePair(activeJourney?.pickupCoordinates),
      pickupDoorNumber: activeJourney?.pickupDoorNumber || "",
      dropoffs: dropoffRows.map(row => row.address || ""),
      dropoffCoords: dropoffRows.map(row => getCoordinatePair(row.coordinates)),
      dropoffDoorNumbers: dropoffRows.map(row => row.doorNumber || ""),
      dropoffTerminals: dropoffRows.map(row => row.terminal || ""),
      dropoffIsAirportList,

      pickupIsAirport: isAirportLocation(activeJourney?.pickup),
      dropoffIsAirport: dropoffIsAirportList.some(Boolean),

      date: formatDate(activeJourney?.date) || "",
      hour: activeJourney?.hour || "",
      minute: activeJourney?.minute || "",

      notes: activeJourney?.notes || "",
      flightNumber: activeJourney?.flightNumber || "",
      arrivefrom: activeJourney?.arrivefrom || "",
      pickmeAfter: activeJourney?.pickmeAfter || "",
      terminal: activeJourney?.terminal || "",
    };
  };

  const calculateMultiStopDistance = async (
    journey,
    distanceMutation
  ) => {
    const pickupCoords = formatCoordinates(journey.pickupCoords);

    const dropoffCoords = (journey.dropoffs || [])
      .map((address, index) =>
        address?.trim()
          ? formatCoordinates(journey.dropoffCoords?.[index])
          : null
      )
      .filter(Boolean);

    if (
      !pickupCoords ||
      !dropoffCoords.length ||
      dropoffCoords.length !==
      journey.dropoffs.filter(address => address?.trim()).length
    ) {
      return null;
    }

    const stops = [pickupCoords, ...dropoffCoords];

    let totalMeters = 0;
    const durations = [];
    const legs = [];

    for (let i = 0; i < stops.length - 1; i++) {
      const origin = stops[i];
      const destination = stops[i + 1];

      const response = await new Promise((resolve, reject) => {
        distanceMutation(
          {
            __endpoint__:
              `${EndPoints.getDistance}` +
              `?origin=${encodeURIComponent(origin)}` +
              `&destinations=${encodeURIComponent(destination)}` +
              `&companyId=${companyId}`,
          },
          {
            onSuccess: resolve,
            onError: reject,
          }
        );
      });

      totalMeters += Number(
        response?.distanceValue ??
        response?.totalDistanceValue ??
        0
      );

      if (response?.durationText) {
        durations.push(response.durationText);
      }

      legs.push(...(response?.legs || []));
    }

    const totalMiles = (totalMeters / 1000) * 0.621371;

    return {
      miles: totalMiles,
      distanceText: `${totalMiles.toFixed(2)} miles`,
      durationText: durations.join(" + "),
      legs,
    };
  };

  useEffect(() => {
    if ((isCorporate || isSocialProvider) && user?.email) {
      setPassengerDetails(prev => ({
        ...prev,
        email: user.email,
      }));

      formikRef.current?.setFieldValue("email", user.email);
    }
  }, [isCorporate, isSocialProvider, user?.email]);


  useEffect(() => {

    if (mode === "edit" && booking) {

      setPassengerDetails({
        name: booking?.passenger?.name || "",
        email: booking?.passenger?.email || "",
        phone: formatPhone(booking?.passenger?.phone),
        fullPhone: booking?.passenger?.phone || "",
      });

      if (booking?.paymentMethod) {
        setSelectedPaymentMethod(booking.paymentMethod);
      }
      if (booking?.driverTip != null) {
        setDriverTip(String(booking.driverTip));
      }
      if (booking?.voucher && booking?.voucherApplied !== false) {
        setSelectedVoucherCode(booking.voucher);
        setIsVoucherApplied(true);
        appliedVoucher.current = vouchers.find(
          item =>
            item?.voucher?.toLowerCase() ===
            booking.voucher.toLowerCase()
        ) || null;
      }

      formikRef.current?.setFieldValue(
        "name",
        booking?.passenger?.name || ""
      );

      formikRef.current?.setFieldValue(
        "email",
        booking?.passenger?.email || ""
      );

      formikRef.current?.setFieldValue(
        "phone",
        formatPhone(
          booking?.passenger?.phone
        ) || ""
      );

      const isReturnJourneyBooking = booking?.returnJourneyToggle === true;
      const activeJourney = isReturnJourneyBooking ? booking?.returnJourney : booking?.primaryJourney;
      const mappedJourney = buildJourneyState(activeJourney);

      setJourneyData(mappedJourney);

      if (isReturnJourneyBooking) {
        setIsReturnJourney(true);
        setReturnJourneyData(mappedJourney);
        setReturnFare(booking?.returnJourneyFare || 0);
      } else {
        setFare(booking?.journeyFare || 0);
      }

      setSelectedVehicle(booking?.vehicle || null);

      setVehicleExtras({
        [booking?.vehicle?._id]: {
          passenger: booking?.vehicle?.passenger || 0,
          childSeat: booking?.vehicle?.childSeat || 0,
          babySeat: booking?.vehicle?.babySeat || 0,
          childSeatType: booking?.vehicle?.childSeatType || 0,
          boosterSeat: booking?.vehicle?.boosterSeat || 0,
          handLuggage: booking?.vehicle?.handLuggage || 0,
          checkinLuggage: booking?.vehicle?.checkinLuggage || 0,
        }
      });

      if (booking?.mode === "Hourly") {
        setBookingMode("Hourly");

        if (booking?.hourlyWarning) {
          setHourlyWarning(booking.hourlyWarning);
        }
      }

    }

  }, [booking, vouchersResponse]);


  useEffect(() => {
    if (mode === "edit" && booking) {

      if (
        booking?.paymentMethod &&
        paymentMethodsData?.data?.paymentOptions
      ) {
        const matchedMethod =
          paymentMethodsData.data.paymentOptions.find(
            item =>
              item.paymentMethod === booking.paymentMethod
          );

        setSelectedPaymentMethod(
          matchedMethod?.customName ||
          booking.paymentMethod
        );
      }

    }
  }, [booking, paymentMethodsData]);

  useEffect(() => {
    if (mode !== "edit" || !booking?.vehicle || !data?.length) return;

    const bookingVehicleName = booking.vehicle.vehicleName
      ?.trim()
      ?.toLowerCase();

    const matchedVehicle = data.find(
      v =>
        v.vehicleName?.trim()?.toLowerCase() === bookingVehicleName
    );

    if (!matchedVehicle) return;

    setSelectedVehicle(matchedVehicle);

    formikRef.current?.setFieldValue("vehicle", matchedVehicle);

    setVehicleExtras({
      [matchedVehicle._id]: {
        passenger: booking?.vehicle?.passenger || 0,
        childSeat: booking?.vehicle?.childSeat || 0,
        babySeat: booking?.vehicle?.babySeat || 0,
        childSeatType: booking?.vehicle?.childSeatType || 0,
        boosterSeat: booking?.vehicle?.boosterSeat || 0,
        handLuggage: booking?.vehicle?.handLuggage || 0,
        checkinLuggage: booking?.vehicle?.checkinLuggage || 0,
      },
    });
  }, [mode, booking, data]);


  useEffect(() => {
    if (
      bookingMode === "Hourly" &&
      mode === "edit" &&
      booking?.mode === "Hourly" &&
      hourlyData &&
      hourlyData.length > 0 &&
      selectedVehicle &&
      !selectedHourly
    ) {
      const matchedHourly = hourlyData.find(option =>
        option.vehicleRates &&
        option.vehicleRates[selectedVehicle?.vehicleName]
      );

      if (matchedHourly) {
        setSelectedHourly(matchedHourly);
      }
    }
  }, [bookingMode, mode, booking?.mode, hourlyData, selectedVehicle]);

  useEffect(() => {
    let cancelled = false;

    const calculateDistance = async () => {
      try {
        const result = await calculateMultiStopDistance(
          journeyData,
          getDistance
        );

        if (cancelled || !result) return;

        setTripDistance(result.miles);
        setDistanceText(result.distanceText);
        setDurationText(result.durationText);
        setRouteLegs(result.legs);
      } catch (error) {
        console.log("Multi-stop distance error:", error);
      }
    };

    calculateDistance();

    return () => {
      cancelled = true;
    };
  }, [
    journeyData.pickupCoords,
    journeyData.dropoffCoords,
    journeyData.dropoffs,
    companyId,
    getDistance,
  ]);

  useEffect(() => {
    let cancelled = false;

    const calculateReturnDistance = async () => {
      try {
        const result = await calculateMultiStopDistance(
          returnJourneyData,
          getReturnDistance
        );

        if (cancelled || !result) return;

        setReturnTripDistance(result.miles);
        setReturnDistanceText(result.distanceText);
        setReturnDurationText(result.durationText);
        setReturnRouteLegs(result.legs);
      } catch (error) {
        console.log("Return multi-stop distance error:", error);
      }
    };

    calculateReturnDistance();

    return () => {
      cancelled = true;
    };
  }, [
    returnJourneyData.pickupCoords,
    returnJourneyData.dropoffCoords,
    returnJourneyData.dropoffs,
    companyId,
    getReturnDistance,
  ]);

  const applyGeneralCharges = (
    baseFare,
    journeyDataParam = journeyData,
    includeVoucher = true
  ) => {
    let total = Number(baseFare || 0);

    const currentExtras = vehicleExtras[selectedVehicle?._id] || {
      passenger: 0,
      childSeat: 0,
      babySeat: 0,
      childSeatType: 0,
      boosterSeat: 0,
      handLuggage: 0,
      checkinLuggage: 0,
    };

    const childSeats =
      Number(currentExtras?.childSeat || 0);

    const childSeatPrice =
      Number(generalData?.childSeatPrice || 0);

    total += childSeats * childSeatPrice;

    if (journeyDataParam?.pickupIsAirport) {
      total += Number(generalData?.pickupAirportPrice || 0);
    }

    if (journeyDataParam?.dropoffIsAirport) {
      total += Number(generalData?.dropoffAirportPrice || 0);
    }

    const extraStops =
      Math.max(
        (journeyDataParam?.dropoffs?.filter((x) => x?.trim())?.length || 1) - 1,
        0
      );

    total +=
      extraStops *
      Number(generalData?.minAdditionalDropOff || 0);

    total += calculateExtrasFare();

    total = Math.max(total, 0);
    return Number(
      (includeVoucher ? applyVoucherDiscount(total) : total).toFixed(2)
    );
  };

  const calculateSlabFare = (distance, slabs = []) => {
    const fareDistance =
      Math.floor(Number(distance || 0) * 10) / 10;
    let remainingDistance = fareDistance;
    let totalFare = 0;

    for (let i = 0; i < slabs.length; i++) {
      const slab = slabs[i];

      const from = Number(slab.from);
      const to = Number(slab.to);
      const slabPrice = Number(slab.price);

      if (remainingDistance <= 0) break;

      const slabRange = to - from;

      if (slabRange <= 0) continue;

      const distanceInThisSlab = Math.min(remainingDistance, slabRange);

      const pricePerMile = slabPrice / slabRange;

      totalFare += distanceInThisSlab * pricePerMile;

      remainingDistance -= distanceInThisSlab;
    }

    return Number(totalFare.toFixed(2));
  };


  const applyVehiclePercentage = (baseFare) => {
    const price = Number(baseFare || 0);

    if (selectedVehicle?.priceType !== "Percentage") {
      return price;
    }

    const percentage = Number(
      selectedVehicle?.percentageIncrease || 0
    );

    return price + (price * percentage) / 100;
  };

  const calculateFare = () => {
    let fareCalculated = false;

    if (bookingMode === "Hourly") {
      if (!selectedHourly || !selectedVehicle || tripDistance === 0) {
        setFare(0);
        return;
      }

      const vehicleName = selectedVehicle?.vehicleName;
      const ratePerHour = selectedHourly?.vehicleRates?.[vehicleName];

      if (!ratePerHour) {
        setFare(0);
        return;
      }

      const allowedDistance = Number(selectedHourly.distance || 0);
      const actualDistance = Number(tripDistance || 0);

      if (actualDistance > allowedDistance) {
        const allowedDistance = Number(selectedHourly.distance || 0);
        const allowedHours = Number(selectedHourly.hours || 0);
        const actualDistance = Number(tripDistance || 0);

        let hourlyWarning = "";

        if (actualDistance > allowedDistance) {
          hourlyWarning = `You've selected ${allowedDistance} miles for ${allowedHours} hours, but your trip is ${actualDistance.toFixed(2)} miles. Prices are shown for your selected package. Extra charges may apply.`;

          setFare(Number(ratePerHour));
          setHourlyWarning(hourlyWarning);

          return;
        }

        // Alert.alert("Warning", hourlyWarning);

        setFare(Number(ratePerHour));

        setHourlyWarning(hourlyWarning);

        return;
      }

      setHourlyWarning("");
      setFare(Number(ratePerHour));

      setFare(Number(ratePerHour));
      return;
    }

    if (!journeyData.pickup || !journeyData.dropoffs?.length) {
      setFare(0);
      return;
    }

    const pickupAddress = journeyData.pickup?.toLowerCase() || "";
    const dropoffAddress =
      journeyData.dropoffs.find(d => d?.trim())?.toLowerCase() || "";

    const pickupPostcode = extractPostcode(journeyData.pickup);
    const dropoffPostcode = extractPostcode(
      journeyData.dropoffs.find(d => d?.trim())
    );

    if (pickupPostcode && dropoffPostcode) {
      const matchedRoute = postcodePrices.find(item =>
        (item.pickup === pickupPostcode && item.dropoff === dropoffPostcode) ||
        (item.pickup === dropoffPostcode && item.dropoff === pickupPostcode)
      );

      if (matchedRoute) {
        const basePrice = Number(matchedRoute.price || 0);

        const vehiclePrice = applyVehiclePercentage(basePrice);

        const finalFare = applyGeneralCharges(vehiclePrice);

        console.log("POSTCODE FARE CALCULATION:", {
          vehicle: selectedVehicle?.vehicleName,
          basePrice,
          percentageIncrease: selectedVehicle?.percentageIncrease,
          vehiclePrice,
          finalFare,
        });

        setFare(finalFare);
        fareCalculated = true;
      }
    }

    if (!fareCalculated) {
      const matchedFixed = fixedData?.find(item => {
        const pickupMatch = pickupAddress.includes(item.pickup?.toLowerCase());
        const dropoffMatch = dropoffAddress.includes(item.dropoff?.toLowerCase());

        const reversePickupMatch = pickupAddress.includes(item.dropoff?.toLowerCase());
        const reverseDropoffMatch = dropoffAddress.includes(item.pickup?.toLowerCase());

        return (
          (pickupMatch && dropoffMatch) ||
          (reversePickupMatch && reverseDropoffMatch)
        );
      });

      if (matchedFixed) {
        const finalFare = applyGeneralCharges(matchedFixed.price);
        setFare(finalFare);
        fareCalculated = true;

        // console.log("FIXED FARE:", finalFare);
      }
    }

    const totalMiles = tripDistance;

    // console.log("TOTAL MILES:", totalMiles);
    // console.log("SLABS:", selectedVehicle?.slabs);

    const baseFare = calculateSlabFare(
      totalMiles,
      selectedVehicle?.slabs || []
    );

    // console.log("BASE FARE:", baseFare);

    if (!fareCalculated && baseFare > 0) {
      const finalFare = applyGeneralCharges(baseFare);
      setFare(finalFare);
      fareCalculated = true;

      // console.log("FINAL FARE (WITH CHARGES):", finalFare);
    }

    if (!fareCalculated) {
      // console.log("NO FARE CALCULATED → 0");
      setFare(0);
    }
  };

  const calculateReturnFare = () => {
    let fareCalculated = false;

    if (bookingMode === "Hourly") {
      if (!selectedHourly || !selectedVehicle) {
        setReturnFare(0);
        return;
      }

      const vehicleName = selectedVehicle?.vehicleName;
      const ratePerHour = selectedHourly?.vehicleRates?.[vehicleName];

      if (ratePerHour) {
        setReturnFare(Number(ratePerHour));
        return;
      }

      setReturnFare(0);
      return;
    }

    if (!returnJourneyData.pickup || !returnJourneyData.dropoffs?.length) {
      setReturnFare(0);
      return;
    }

    const pickupAddress = returnJourneyData.pickup?.toLowerCase() || "";
    const dropoffAddress =
      returnJourneyData.dropoffs.find(d => d?.trim())?.toLowerCase() || "";

    const pickupPostcode = extractPostcode(returnJourneyData.pickup);
    const dropoffPostcode = extractPostcode(
      returnJourneyData.dropoffs.find(d => d?.trim())
    );

    if (pickupPostcode && dropoffPostcode) {
      const matchedRoute = postcodePrices.find(item => {
        const isForward =
          item.pickup === pickupPostcode &&
          item.dropoff === dropoffPostcode;

        const isReverse =
          item.pickup === dropoffPostcode &&
          item.dropoff === pickupPostcode;

        return (isForward || isReverse) && item.direction === "both ways";
      });

      if (matchedRoute) {
        const basePrice = Number(matchedRoute.price || 0);

        const vehiclePrice = applyVehiclePercentage(basePrice);

        const finalFare = applyGeneralCharges(
          vehiclePrice,
          returnJourneyData
        );

        console.log("RETURN POSTCODE FARE:", {
          vehicle: selectedVehicle?.vehicleName,
          basePrice,
          percentageIncrease: selectedVehicle?.percentageIncrease,
          vehiclePrice,
          finalFare,
        });

        setReturnFare(finalFare);
        fareCalculated = true;
      }
    }

    if (!fareCalculated) {
      const matchedFixed = fixedData?.find(item => {
        const pickupMatch = pickupAddress.includes(item.pickup?.toLowerCase());
        const dropoffMatch = dropoffAddress.includes(item.dropoff?.toLowerCase());

        const reversePickupMatch = pickupAddress.includes(item.dropoff?.toLowerCase());
        const reverseDropoffMatch = dropoffAddress.includes(item.pickup?.toLowerCase());

        return (
          (pickupMatch && dropoffMatch) ||
          (reversePickupMatch && reverseDropoffMatch)
        );
      });

      if (matchedFixed) {
        const finalFare = applyGeneralCharges(
          matchedFixed.price,
          returnJourneyData
        );

        setReturnFare(finalFare);
        fareCalculated = true;
      }
    }

    const totalMiles = returnTripDistance;

    // console.log("RETURN TOTAL MILES:", totalMiles);
    // console.log("RETURN SLABS:", selectedVehicle?.slabs);

    const baseFare = calculateSlabFare(
      totalMiles,
      selectedVehicle?.slabs || []
    );

    // console.log("RETURN BASE FARE:", baseFare);

    if (!fareCalculated && baseFare > 0) {
      const finalFare = applyGeneralCharges(
        baseFare,
        returnJourneyData
      );

      setReturnFare(finalFare);
      fareCalculated = true;

      // console.log("RETURN FINAL FARE:", finalFare);
    }

    if (!fareCalculated) {
      setReturnFare(0);
    }
  };

  const handleVoucherSelect = voucher => {
    if (!isVoucherAvailable(voucher)) {
      toastUtils.showError(
        "Voucher unavailable",
        "This voucher is expired or unavailable."
      );
      return;
    }

    appliedVoucher.current = voucher;
    setSelectedVoucherCode(voucher.voucher);
    setIsVoucherApplied(true);
    calculateFare();
    if (isReturnJourney) calculateReturnFare();
  };

  const handleVoucherRemove = () => {
    appliedVoucher.current = null;
    setSelectedVoucherCode("");
    setIsVoucherApplied(false);
    calculateFare();
    if (isReturnJourney) calculateReturnFare();
  };

  const mapDropoffsToPrimaryJourney = (journeyData, fare, distanceText = "",
    durationText = ""
  ) => {
    const coords = journeyData.dropoffCoords || [];
    const doorNumbers = journeyData.dropoffDoorNumbers || [];
    const terminals = journeyData.dropoffTerminals || [];
    const getLat = (coordinate) => coordinate?.lat ?? coordinate?.latitude ?? null;
    const getLng = (coordinate) => coordinate?.lng ?? coordinate?.longitude ?? null;

    return {
      pickup: journeyData.pickup,
      dropoff: journeyData.dropoffs[0] || null,

      additionalDropoff1: journeyData.dropoffs[1] || null,
      additionalDropoff2: journeyData.dropoffs[2] || null,
      additionalDropoff3: journeyData.dropoffs[3] || null,
      additionalDropoff4: journeyData.dropoffs[4] || null,

      pickupCoordinates: {
        latitude: getLat(journeyData.pickupCoords),
        longitude: getLng(journeyData.pickupCoords),
      },
      pickupDoorNumber: journeyData.pickupDoorNumber || "",

      dropoffCoordinates: {
        latitude: getLat(coords[0]),
        longitude: getLng(coords[0]),
      },
      dropoffDoorNumber0: doorNumbers[0] || "",
      dropoff_terminal_0: terminals[0] || "",

      additionalDropoff1Coordinates: {
        latitude: getLat(coords[1]),
        longitude: getLng(coords[1]),
      },
      dropoffDoorNumber1: doorNumbers[1] || "",
      dropoff_terminal_1: terminals[1] || "",

      additionalDropoff2Coordinates: {
        latitude: getLat(coords[2]),
        longitude: getLng(coords[2]),
      },
      dropoffDoorNumber2: doorNumbers[2] || "",
      dropoff_terminal_2: terminals[2] || "",

      additionalDropoff3Coordinates: {
        latitude: getLat(coords[3]),
        longitude: getLng(coords[3]),
      },
      dropoffDoorNumber3: doorNumbers[3] || "",
      dropoff_terminal_3: terminals[3] || "",

      additionalDropoff4Coordinates: {
        latitude: getLat(coords[4]),
        longitude: getLng(coords[4]),
      },
      dropoffDoorNumber4: doorNumbers[4] || "",
      dropoff_terminal_4: terminals[4] || "",

      distanceText,
      durationText,


      date: journeyData.date,
      hour: String(journeyData.hour).padStart(2, "0"),
      minute: String(journeyData.minute).padStart(2, "0"),

      notes: journeyData.notes || "",
      flightNumber: journeyData.flightNumber || "",
      arrivefrom: journeyData.arrivefrom || "",
      pickmeAfter: journeyData.pickmeAfter || "",
      terminal: journeyData.terminal || "",

      fare: Number(fare) || 0
    };
  };

  const handleCloseReturnModal = () => {
    setShowReturnJourneyModal(false);
  };

  const totalFare =
    (isReturnJourney
      ? Number(fare || 0) + Number(returnFare || 0)
      : Number(fare || 0)) +
    (generalData?.driverTipEnabled ? Number(driverTip || 0) : 0);
  const displayedFare =
    Number(fare || 0) +
    (generalData?.driverTipEnabled ? Number(driverTip || 0) : 0);

  const openStripePaymentSheet = async () => {
    try {

      const response = await new Promise((resolve, reject) => {
        payMutate(
          {
            amount: totalFare,
            currency: "gbp",
            customerEmail: user?.email,
            saveCard: true,
            metadata: {
              companyId: user?.companyId,
            },
          },
          {
            onSuccess: resolve,
            onError: reject,
          }
        );
      });

      // console.log("PAYMENT API RESPONSE:", response);

      const clientSecret = response?.clientSecret;
      const customerId = response?.customerId;
      const ephemeralKey = response?.ephemeralKey;

      if (!clientSecret) {
        toastUtils.showError("Payment Error", "Client secret not found");
        return false;
      }

      // INIT PAYMENT SHEET
      const { error: initError } = await initPaymentSheet({
        merchantDisplayName: "Booking App",
        paymentIntentClientSecret: clientSecret,

        // Card Saving
        ...(customerId && ephemeralKey
          ? {
            customerId,
            customerEphemeralKeySecret: ephemeralKey,
            savePaymentMethod: true,
          }
          : {}),

        allowsDelayedPaymentMethods: true,
      });

      if (initError) {
        console.log("INIT ERROR:", initError);
        toastUtils.showError("Stripe Error", initError.message);
        return false;
      }

      const { error: paymentError } = await presentPaymentSheet();

      if (paymentError) {
        console.log("PAYMENT SHEET ERROR:", paymentError);
        toastUtils.showError("Payment Failed", paymentError.message);
        return false;
      }

      toastUtils.showSuccess("Payment Success", "Payment completed successfully");
      return true;

    } catch (err) {
      console.log("STRIPE ERROR:", err);
      toastUtils.showError("Payment Failed", err?.message || "Something went wrong");
      return false;
    }
  };

  const openPaypalPayment = async () => {
    try {
      const createOrderResponse = await new Promise((resolve, reject) => {
        createOrderMutate(
          {
            amount: Number(totalFare || 0),
            companyId: user?.companyId,
            passengerEmail: passengerDetails?.email || user?.email,
          },
          {
            onSuccess: resolve,
            onError: reject,
          }
        );
      });

      // console.log("PAYPAL CREATE ORDER RESPONSE:", createOrderResponse);

      const orderID =
        createOrderResponse?.orderID ||
        createOrderResponse?.orderId ||
        createOrderResponse?.id;

      const approvalUrl =
        createOrderResponse?.approveUrl ||
        createOrderResponse?.approvalUrl ||
        createOrderResponse?.approval_url ||
        createOrderResponse?.links?.find(item => item?.rel === "approve")?.href;

      if (!orderID || !approvalUrl) {
        toastUtils.showError(
          "PayPal Error",
          "PayPal order or approval link not found"
        );
        return false;
      }

      setPaypalOrderID(orderID);
      setPaypalApprovalUrl(approvalUrl);
      setShowPaypalWebView(true);

      return await new Promise(resolve => {
        paypalResolveRef.current = resolve;
      });
    } catch (error) {
      console.log("PAYPAL CREATE ORDER ERROR:", error);

      toastUtils.showError(
        "PayPal Failed",
        error?.message || "Something went wrong"
      );

      return false;
    }
  };

  const getPaymentMethodLabel = (method) => {
    if (String(method || "").toLowerCase() === "stripe") {
      return "Pay Via Debit/Credit Card";
    }

    return method || "";
  };

  const handlePaypalNavigation = async (navState) => {
    const url = navState?.url || "";

    // console.log("PAYPAL WEBVIEW URL:", url);

    if (url.includes("paypal-success")) {
      try {
        setShowPaypalWebView(false);

        const captureResponse = await new Promise((resolve, reject) => {
          captureOrderMutate(
            {
              orderID: paypalOrderID,
              companyId: user?.companyId,
              passengerEmail: passengerDetails?.email || user?.email,
            },
            {
              onSuccess: resolve,
              onError: reject,
            }
          );
        });

        // console.log("PAYPAL CAPTURE RESPONSE:", captureResponse)

        const isPaid =
          captureResponse?.status === "COMPLETED" ||
          captureResponse?.capture?.status === "COMPLETED" ||
          captureResponse?.data?.status === "COMPLETED" ||
          captureResponse?.success === true;

        if (!isPaid) {
          toastUtils.showError(
            "PayPal Failed",
            "Payment was not completed"
          );

          paypalResolveRef.current?.(false);
          paypalResolveRef.current = null;
          return;
        }

        toastUtils.showSuccess(
          "PayPal Success",
          "Payment completed successfully"
        );

        paypalResolveRef.current?.(true);
        paypalResolveRef.current = null;
        return;
      } catch (error) {
        console.log("PAYPAL CAPTURE ERROR:", error);

        toastUtils.showError(
          "PayPal Failed",
          error?.message || "Could not capture PayPal payment"
        );

        paypalResolveRef.current?.(false);
        paypalResolveRef.current = null;
        return;
      }
    }

    if (url.includes("paypal-cancel")) {
      setShowPaypalWebView(false);

      toastUtils.showError(
        "PayPal Cancelled",
        "Payment was cancelled"
      );

      paypalResolveRef.current?.(false);
      paypalResolveRef.current = null;
    }
  };


  useEffect(() => {
    calculateFare();
  }, [
    bookingMode,
    journeyData.pickup,
    journeyData.dropoffs,
    selectedVehicle,
    vehicleExtras,
    postCodePriceData,
    fixedResponse,
    selectedHourly,
    hourlyResponse,
    tripDistance,
    selectedVoucherCode,
    selectedPaymentMethod,
    generalResponse,
    discountSurchargeResponse
  ]);

  useEffect(() => {
    calculateReturnFare();
  }, [
    bookingMode,
    returnJourneyData.pickup,
    returnJourneyData.dropoffs,
    selectedVehicle,
    vehicleExtras,
    postCodePriceData,
    fixedResponse,
    selectedHourly,
    hourlyResponse,
    isReturnJourney,
    returnTripDistance,
    selectedVoucherCode,
    selectedPaymentMethod,
    generalResponse,
    discountSurchargeResponse
  ]);


  return (
    <Formik
      innerRef={formikRef}
      validateOnChange={true}
      validateOnBlur={true}
      enableReinitialize={true}
      initialValues={{
        name: passengerDetails.name,
        email: passengerDetails.email,
        phone: passengerDetails.phone,
        pickup: journeyData.pickup,
        dropoff: journeyData.dropoffs?.[0] || "",
        date: journeyData.date,
        hour: journeyData.hour,
        minute: journeyData.minute,
        vehicle: selectedVehicle,
      }}

      validationSchema={validationNewBookingSchema}

      onSubmit={async () => {

        const settings = settingData?.setting;

        const isEditingReturnJourney =
          mode === "edit" &&
          booking?.returnJourneyToggle === true;

        const activeJourney = isEditingReturnJourney
          ? returnJourneyData
          : journeyData;

        const bookingTimeError = validateAdvanceBooking(
          activeJourney,
          settings,
          isEditingReturnJourney ? "Return pickup" : "Pickup"
        );

        if (bookingTimeError) {
          Alert.alert("Invalid Booking Time", bookingTimeError);
          return;
        }

        // Validate return booking when applicable.
        if (isReturnJourney && !isEditingReturnJourney) {
          const returnTimeError = validateAdvanceBooking(
            returnJourneyData,
            settings,
            "Return pickup"
          );

          if (returnTimeError) {
            Alert.alert("Invalid Return Time", returnTimeError);
            return;
          }
        }

        const currentVehicleExtras =
          vehicleExtras[selectedVehicle?._id] || {};

        if (
          !currentVehicleExtras?.passenger ||
          currentVehicleExtras?.passenger <= 0
        ) {

          toastUtils.showError(
            "Passengers Required",
            "Please select at least 1 passenger"
          );

          return;
        }

        if (bookingMode === "Hourly" && !selectedHourly?._id) {
          toastUtils.showError(
            "Hourly Package Required",
            "Please select an hourly package"
          );

          return;
        }

        if (!selectedPaymentMethod) {

          toastUtils.showError(
            "Payment Method Required",
            "Please select a payment method"
          );

          return;
        }
        // const currentVehicleExtras = vehicleExtras[selectedVehicle?._id] || {
        //   passenger: 0,
        //   childSeat: 0,
        //   babySeat: 0,
        //   childSeatType: 0,
        //   boosterSeat: 0,
        //   handLuggage: 0,
        //   checkinLuggage: 0,
        // };

        const basePayload = {
          companyId: user?.companyId,
          voucher: appliedVoucher.current ? selectedVoucherCode : "",
          voucherApplied: Boolean(appliedVoucher.current),
          driverTip: generalData?.driverTipEnabled
            ? Number(driverTip || 0)
            : 0,
          totalBookingFare: Number(totalFare || 0),
          mode: bookingMode,
          hourlyWarning: hourlyWarning || "",
          ...(bookingMode === "Hourly" && selectedHourly?._id && { hourlyOption: selectedHourly._id }),

          vehicle: {
            vehicleName: selectedVehicle?.vehicleName,
            passenger: currentVehicleExtras?.passenger || 0,
            childSeat: currentVehicleExtras?.childSeat || 0,
            babySeat: currentVehicleExtras?.babySeat || 0,
            childSeatType: currentVehicleExtras?.childSeatType || 0,
            boosterSeat: currentVehicleExtras?.boosterSeat || 0,
            handLuggage: currentVehicleExtras?.handLuggage || 0,
            checkinLuggage: currentVehicleExtras?.checkinLuggage || 0,
          },

          passenger: {
            name: passengerDetails?.name,
            email: passengerDetails?.email,
            phone: passengerDetails?.fullPhone,
          },

          paymentMethod:
            selectedPaymentMethod === "Stripe"
              ? "stripe"
              : selectedPaymentMethod === "PayPal" ||
                selectedPaymentMethod === "Pay Via PayPal"
                ? "paypal"
                : selectedPaymentMethod
        };

        try {

          if (
            selectedPaymentMethod ===
            "Stripe"
          ) {

            const paymentSuccess =
              await openStripePaymentSheet();

            if (!paymentSuccess) {
              return;
            }
          }

          if (
            selectedPaymentMethod === "PayPal" ||
            selectedPaymentMethod === "Pay Via PayPal"
          ) {
            const paymentSuccess = await openPaypalPayment();

            if (!paymentSuccess) {
              return;
            }
          }
          const isEditingReturnJourney = mode === "edit" && booking?.returnJourneyToggle === true;

          if (mode === "edit" && isEditingReturnJourney) {
            const returnBody = {
              ...basePayload,
              returnJourneyToggle: true,
              returnJourney: mapDropoffsToPrimaryJourney(
                returnJourneyData,
                returnFare,
                returnDistanceText,
                returnDurationText

              ),
              returnJourneyFare: Number(returnFare) || 0,
              journeyFare: 0,
            };

            // console.log("Return Journey Edit Payload:", returnBody);

            await new Promise((resolve, reject) => {
              updateBookingMutate(
                {
                  bookingData: returnBody,
                },
                {
                  onSuccess: resolve,
                  onError: reject,
                }
              );
            });
          } else if (mode === "edit" && !isEditingReturnJourney) {
            const primaryBody = {
              ...basePayload,
              returnJourneyToggle: false,
              primaryJourney: mapDropoffsToPrimaryJourney(journeyData, fare, distanceText, durationText),
              journeyFare: Number(fare) || 0,
            };

            console.log("Primary Journey Edit Payload:", primaryBody);

            await new Promise((resolve, reject) => {
              updateBookingMutate(
                {
                  bookingData: primaryBody,
                },
                {
                  onSuccess: resolve,
                  onError: reject,
                }
              );
            });

            if (isReturnJourney) {
              const returnBody = {
                ...basePayload,
                returnJourneyToggle: true,
                returnJourney: mapDropoffsToPrimaryJourney(
                  returnJourneyData,
                  returnFare,
                  returnDistanceText,
                  returnDurationText
                ),
                returnJourneyFare: Number(returnFare) || 0,
                journeyFare: 0,
              };

              console.log("Return Journey Create From Edit Payload:", returnBody);

              await new Promise((resolve, reject) => {
                mutate(returnBody, {
                  onSuccess: resolve,
                  onError: reject,
                });
              });
            }
          } else {
            const primaryBody = {
              ...basePayload,
              returnJourneyToggle: false,
              primaryJourney: mapDropoffsToPrimaryJourney(journeyData, fare, distanceText, durationText),
              journeyFare: Number(fare) || 0,
            };

            console.log("Primary Payload:", primaryBody);

            await new Promise((resolve, reject) => {
              mutate(primaryBody, {
                onSuccess: resolve,
                onError: reject,
              });
            });

            // If return journey is enabled, create return journey as well
            if (isReturnJourney) {
              const returnBody = {
                ...basePayload,
                returnJourneyToggle: true,
                returnJourney: mapDropoffsToPrimaryJourney(
                  returnJourneyData,
                  returnFare,
                  returnDistanceText,
                  returnDurationText
                ),
                returnJourneyFare: Number(returnFare) || 0,
                journeyFare: 0,
              };

              console.log("Return Payload:", returnBody);

              await new Promise((resolve, reject) => {
                mutate(returnBody, {
                  onSuccess: resolve,
                  onError: reject,
                });
              });
            }
          }

          toastUtils.showSuccess(
            mode === "edit" ? "Booking Updated" : "Booking Created",
            isReturnJourney || isEditingReturnJourney
              ? "Journey processed successfully"
              : "Booking processed successfully"
          );

          navigation.goBack();
        } catch (error) {
          toastUtils.showError(
            "Booking Failed",
            error.message || "Something went wrong"
          );
        }
      }}
    >
      {({ handleSubmit, errors, values, touched, setFieldValue, setFieldTouched, validateForm
      }) => (

        <View style={{ flex: 1, backgroundColor: colors.white }}>
          <View style={styles.header}>
            <TouchableOpacity
              style={styles.headerIcon}
              onPress={() => navigation.goBack()}
            >
              <Icons.ArrowLeft size={26} color={colors.white} />
            </TouchableOpacity>

            <Text style={styles.headerTitle}>
              {mode === "edit" ? "Edit Booking" : "New Booking"}
            </Text>

            <TouchableOpacity activeOpacity={0.7} onPress={handleRefresh}>
              <Icons.RefreshCcw size={24} color={colors.white} />
            </TouchableOpacity>
          </View>

          <KeyboardAwareScrollView
            style={styles.midContainer}
            contentContainerStyle={{
              flexGrow: 1,
              paddingBottom: 30,
            }}
            enableOnAndroid={true}
            extraScrollHeight={190}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={handleRefresh}
              />
            }
          >
            <View style={styles.tabsContainer}>
              {TABS.map((tab) => {
                const isSelected = bookingMode === tab;

                return (
                  <TouchableOpacity
                    key={tab}
                    style={[styles.tabButton, isSelected && styles.activeTab]}
                    onPress={() => {
                      setBookingMode(tab);

                      if (tab === "Transfer") {
                        setSelectedHourly(null);
                        setHourlyWarning("");
                      }

                      if (tab === "Hourly") {
                        setFare(0);
                      }
                    }}
                  >
                    <Text
                      style={[styles.tabText, isSelected && styles.activeTabText]}
                    >
                      {tab}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <JourneyCard
              journeyData={journeyData}
              setJourneyData={setJourneyData}
              fare={displayedFare}
              mode={bookingMode}
              screenMode={mode}
              booking={booking}
              selectedHourly={selectedHourly}
              setSelectedHourly={setSelectedHourly}
              hourlyData={hourlyData}
              colors={colors}
              symbol={symbol}
              errors={errors}
              touched={touched}
              companyId={companyId}
              setFieldValue={setFieldValue}
              setFieldTouched={setFieldTouched}
              values={values}
              validateForm={validateForm}
              isReturnJourney={isReturnJourney}
              setIsReturnJourney={setIsReturnJourney}
              onOpenReturnModal={() => setShowReturnJourneyModal(true)}
              hourlyWarning={hourlyWarning}
              oldAddresses={savedAddressSuggestions}
              systemSettings={settingData?.setting}
            />

            <VehicleSelection
              vehicles={data || []}
              selectedVehicle={selectedVehicle}
              setSelectedVehicle={setSelectedVehicle}
              vehicleExtras={vehicleExtras}
              setVehicleExtras={setVehicleExtras}
              colors={colors}
              errors={errors}
              touched={touched}
              setFieldValue={setFieldValue}
              setFieldTouched={setFieldTouched}
            />
            <CustomerInfo
              passengerDetails={passengerDetails}
              setPassengerDetails={(data) => {
                setPassengerDetails(data);
              }}
              colors={colors}
              errors={errors}
              touched={touched}
              setFieldTouched={setFieldTouched}
              setFieldValue={setFieldValue}
              values={values}
              validateForm={validateForm}
              isCorporate={isCorporate}
              isEmailLocked={isCorporate || isSocialProvider}
            />
            <View style={styles.paymentContainer}>

              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() =>
                  setShowPaymentMethods(!showPaymentMethods)
                }
                style={styles.paymentHeader}
              >
                <View style={styles.paymentHeaderContent}>
                  <Text style={styles.paymentTitle}>
                    Select Payment Method
                  </Text>
                  {selectedPaymentMethod && (
                    <Text style={styles.selectedPaymentMethod}>
                      {getPaymentMethodLabel(selectedPaymentMethod)}
                    </Text>
                  )}

                  {isReturnJourney && (
                    <Text style={styles.returnPaymentText}>
                      Return included in primary payment
                    </Text>
                  )}
                </View>

                <View style={styles.paymentHeaderRight}>

                  {showPaymentMethods ? (
                    <Icons.ChevronUp
                      size={20}
                      color={colors.black}
                    />
                  ) : (
                    <Icons.ChevronDown
                      size={20}
                      color={colors.black}
                    />
                  )}
                </View>
              </TouchableOpacity>

              {showPaymentMethods && (
                <View style={styles.paymentCard}>

                  {enabledPaymentMethods.map((item, index) => {

                    const isSelected =
                      getPaymentMethodLabel(selectedPaymentMethod) === getPaymentMethodLabel(item.customName);

                    return (
                      <TouchableOpacity
                        key={item.paymentMethod}
                        activeOpacity={0.8}
                        onPress={() => {
                          setSelectedPaymentMethod(
                            String(item.paymentMethod || "").toLowerCase() === "stripe"
                              ? "Stripe"
                              : item.customName
                          );

                          setShowPaymentMethods(false);
                        }}
                        style={[
                          styles.paymentItem,

                          isSelected &&
                          styles.paymentItemSelected,

                          index === enabledPaymentMethods.length - 1 &&
                          styles.paymentItemLast,
                        ]}
                      >
                        <Text
                          style={[
                            styles.paymentText,
                            isSelected && styles.paymentTextSelected,
                          ]}
                        >
                          {String(item.paymentMethod || "").toLowerCase() === "stripe"
                            ? "Pay Via Debit/Credit Card"
                            : item.customName}
                        </Text>

                        {isSelected ? (
                          <Icons.CheckSquare
                            size={22}
                            color={colors.primary}
                          />
                        ) : (
                          <Icons.Square
                            size={22}
                            color={colors.gray400}
                          />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {generalData?.driverTipEnabled && (
                <View style={styles.adjustmentSection}>
                  <Text style={styles.adjustmentLabel}>Driver Tip</Text>
                  <View style={styles.adjustmentRow}>
                    <Text style={styles.currencyLabel}>£</Text>
                    <TextInput
                      value={driverTip}
                      onChangeText={text => {
                        if (text === "" || /^\d*\.?\d{0,2}$/.test(text)) {
                          setDriverTip(text);
                        }
                      }}
                      keyboardType="decimal-pad"
                      placeholder="0.00"
                      placeholderTextColor={colors.gray400 || "#9CA3AF"}
                      style={styles.adjustmentInput}
                    />
                  </View>
                </View>
              )}

              <View style={styles.adjustmentSection}>
                <Text style={styles.adjustmentLabel}>Voucher</Text>
                <View style={styles.voucherRow}>
                  <TextInput
                    value={selectedVoucherCode}
                    onChangeText={text => {
                      if (!appliedVoucher.current) {
                        setSelectedVoucherCode(text.toUpperCase());
                      }
                    }}
                    editable={!isVoucherApplied}
                    placeholder="Enter voucher code"
                    autoCapitalize="characters"
                    placeholderTextColor={colors.gray400 || "#9CA3AF"}
                    style={styles.voucherInput}
                  />
                  <TouchableOpacity
                    disabled={
                      !isVoucherApplied &&
                      !vouchers.some(
                        item =>
                          item?.voucher?.toLowerCase() ===
                          selectedVoucherCode.trim().toLowerCase() &&
                          isVoucherAvailable(item)
                      )
                    }
                    onPress={() => {
                      if (isVoucherApplied) {
                        handleVoucherRemove();
                        return;
                      }
                      const voucher = vouchers.find(
                        item =>
                          item?.voucher?.toLowerCase() ===
                          selectedVoucherCode.trim().toLowerCase()
                      );
                      handleVoucherSelect(voucher);
                    }}
                    style={[
                      styles.voucherButton,
                      !isVoucherApplied &&
                      !vouchers.some(
                        item =>
                          item?.voucher?.toLowerCase() ===
                          selectedVoucherCode.trim().toLowerCase() &&
                          isVoucherAvailable(item)
                      ) &&
                      styles.voucherButtonDisabled,
                    ]}
                  >
                    <Text style={styles.voucherButtonText}>
                      {isVoucherApplied ? "Remove" : "Apply"}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>

            <View style={styles?.buttonContainer}>
              <TouchableOpacity
                activeOpacity={0.8}
                style={styles.submitButton}
                onPress={handleSubmit}
              >
                <Text style={styles.activeTabText}>
                  {mode === "edit" ? "Update Booking" : "Submit Booking"}
                </Text>
              </TouchableOpacity>
            </View>
          </KeyboardAwareScrollView>

          <ReturnJourneyModal
            visible={showReturnJourneyModal}
            onClose={handleCloseReturnModal}
            selectedCompanyId={companyId}
            returnJourneyData={returnJourneyData}
            setReturnJourneyData={setReturnJourneyData}
            colors={colors}
            symbol={symbol}
            returnFare={returnFare}
            primaryJourneyData={journeyData}
          />

          <Modal
            visible={showPaypalWebView}
            animationType="slide"
            onRequestClose={() => {
              setShowPaypalWebView(false);
              paypalResolveRef.current?.(false);
              paypalResolveRef.current = null;
            }}
          >
            <View style={{ flex: 1 }}>
              <View
                style={{
                  height: 55,
                  flexDirection: "row",
                  alignItems: "center",
                  paddingHorizontal: 16,
                  backgroundColor: colors.primary,
                }}
              >
                <TouchableOpacity
                  onPress={() => {
                    setShowPaypalWebView(false);
                    paypalResolveRef.current?.(false);
                    paypalResolveRef.current = null;
                  }}
                >
                  <Text style={{ color: colors.white, fontSize: 16 }}>
                    Cancel
                  </Text>
                </TouchableOpacity>

                <Text
                  style={{
                    flex: 1,
                    textAlign: "center",
                    color: colors.white,
                    fontSize: 18,
                    fontWeight: "700",
                  }}
                >
                  PayPal Payment
                </Text>

                <View style={{ width: 55 }} />
              </View>

              {!!paypalApprovalUrl && (
                <WebView
                  source={{ uri: paypalApprovalUrl }}
                  onNavigationStateChange={handlePaypalNavigation}
                  startInLoadingState
                />
              )}
            </View>
          </Modal>

          <LoaderModal
            visible={
              isPending ||
              updateBookingPending ||
              // paymentIsPending ||
              createOrderPending ||
              captureOrderPending
            }
          />
        </View>

      )}
    </Formik>
  );
};

export default NewBookingScreen;
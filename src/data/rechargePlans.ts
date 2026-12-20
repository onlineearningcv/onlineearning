export type TelecomOperator = 'Jio' | 'Airtel' | 'Vi' | 'BSNL';
export type RechargeCategory = 'all' | 'data' | 'voice' | 'monthly' | 'medium' | 'annual';

export interface RechargePlan {
  id: string;
  price: number;
  validity: string;
  benefit: string;
  category: Exclude<RechargeCategory, 'all'>;
  tag?: string;
}

export const TELECOM_CIRCLES = [
  "Bihar & Jharkhand",
  "Uttar Pradesh (East)",
  "Uttar Pradesh (West)",
  "Delhi NCR",
  "Mumbai",
  "Maharashtra & Goa",
  "Kolkata",
  "West Bengal",
  "Rajasthan",
  "Punjab",
  "Haryana",
  "Madhya Pradesh & CG",
  "Gujarat",
  "Karnataka",
  "Andhra Pradesh & Telangana",
  "Tamil Nadu",
  "Kerala",
  "Assam & North East",
  "All India"
] as const;

export const RECHARGE_CATEGORY_LABELS: { id: RechargeCategory; label: string }[] = [
  { id: 'all', label: 'All Plans' },
  { id: 'data', label: 'Data' },
  { id: 'voice', label: 'Voice / UL' },
  { id: 'monthly', label: '28–30 Days' },
  { id: 'medium', label: '56–90 Days' },
  { id: 'annual', label: 'Annual' },
];

export const VERIFIED_RECHARGE_PLANS: Record<TelecomOperator, RechargePlan[]> = {
  "Jio": [
    {
      "id": "jio-data-11-0",
      "price": 11,
      "validity": "1 Hour",
      "benefit": "10 GB High-Speed Data (1 Hr Booster)",
      "category": "data",
      "tag": "Short Data"
    },
    {
      "id": "jio-data-19-1",
      "price": 19,
      "validity": "1 Day",
      "benefit": "1 GB High-Speed 4G/5G Data Add-on",
      "category": "data",
      "tag": "Short Data"
    },
    {
      "id": "jio-data-29-2",
      "price": 29,
      "validity": "2 Days",
      "benefit": "2 GB High-Speed 4G/5G Data Pack",
      "category": "data",
      "tag": "Short Data"
    },
    {
      "id": "jio-data-55-3",
      "price": 55,
      "validity": "3 Days",
      "benefit": "3 GB High-Speed 4G/5G Data Pack",
      "category": "data",
      "tag": "Short Data"
    },
    {
      "id": "jio-data-77-4",
      "price": 77,
      "validity": "5 Days",
      "benefit": "3 GB High-Speed 4G/5G Data Pack",
      "category": "data",
      "tag": "Short Data"
    },
    {
      "id": "jio-data-111-5",
      "price": 111,
      "validity": "28 Days",
      "benefit": "5 GB High-Speed Data Add-on (No Daily Limit)",
      "category": "data",
      "tag": "Long Data"
    },
    {
      "id": "jio-data-149-6",
      "price": 149,
      "validity": "30 Days",
      "benefit": "10 GB High-Speed Data Pack for 30 Days",
      "category": "data",
      "tag": "Long Data"
    },
    {
      "id": "jio-data-200-7",
      "price": 200,
      "validity": "28 Days",
      "benefit": "30 GB High-Speed Data Pack",
      "category": "data",
      "tag": "Long Data"
    },
    {
      "id": "jio-data-550-8",
      "price": 550,
      "validity": "84 Days",
      "benefit": "90 GB High-Speed Bulk Data Pack (84 Days)",
      "category": "data",
      "tag": "Long Data"
    },
    {
      "id": "jio-voice-177-0",
      "price": 177,
      "validity": "28 Days",
      "benefit": "Unlimited Voice Calls + 300 SMS (Voice Only)",
      "category": "voice",
      "tag": "Voice Only"
    },
    {
      "id": "jio-voice-189-1",
      "price": 189,
      "validity": "28 Days",
      "benefit": "2 GB Total Data + Unlimited Voice Calls + 300 SMS",
      "category": "voice",
      "tag": "Value Pack"
    },
    {
      "id": "jio-monthly-239-0",
      "price": 239,
      "validity": "22 Days",
      "benefit": "1.5 GB/Day (33 GB) + Unlimited Calls + 100 SMS/Day",
      "category": "monthly"
    },
    {
      "id": "jio-monthly-299-1",
      "price": 299,
      "validity": "28 Days",
      "benefit": "1.5 GB/Day (42 GB) + Unlimited Calls + 100 SMS/Day",
      "category": "monthly"
    },
    {
      "id": "jio-monthly-319-2",
      "price": 319,
      "validity": "Calendar Month",
      "benefit": "1.5 GB/Day + Unlimited Calls (Valid for full Calendar Month)",
      "category": "monthly"
    },
    {
      "id": "jio-monthly-349-3",
      "price": 349,
      "validity": "28 Days",
      "benefit": "2 GB/Day (56 GB) + Unlimited 5G Data + Unlimited Calls",
      "category": "monthly",
      "tag": "Unlimited 5G"
    },
    {
      "id": "jio-monthly-399-4",
      "price": 399,
      "validity": "28 Days",
      "benefit": "2.5 GB/Day (70 GB) + Unlimited 5G Data + Unlimited Calls",
      "category": "monthly",
      "tag": "Unlimited 5G"
    },
    {
      "id": "jio-monthly-449-5",
      "price": 449,
      "validity": "28 Days",
      "benefit": "3 GB/Day (84 GB) + Unlimited 5G Data + Unlimited Calls",
      "category": "monthly",
      "tag": "Unlimited 5G"
    },
    {
      "id": "jio-monthly-450-6",
      "price": 450,
      "validity": "36 Days",
      "benefit": "2 GB/Day (72 GB) + Disney+ Hotstar Mobile + Unlimited Calls",
      "category": "monthly",
      "tag": "OTT Pack"
    },
    {
      "id": "jio-monthly-500-7",
      "price": 500,
      "validity": "28 Days",
      "benefit": "2 GB/Day + Multipack OTTs (JioCinema Premium) + Unlimited 5G",
      "category": "monthly",
      "tag": "OTT Pack"
    },
    {
      "id": "jio-medium-579-0",
      "price": 579,
      "validity": "56 Days",
      "benefit": "1.5 GB/Day (84 GB) + Unlimited Calls + 100 SMS/Day",
      "category": "medium"
    },
    {
      "id": "jio-medium-629-1",
      "price": 629,
      "validity": "56 Days",
      "benefit": "2 GB/Day (112 GB) + Unlimited 5G Data + Unlimited Calls",
      "category": "medium",
      "tag": "Unlimited 5G"
    },
    {
      "id": "jio-medium-666-2",
      "price": 666,
      "validity": "70 Days",
      "benefit": "1.5 GB/Day (105 GB) + Unlimited Calls + 100 SMS/Day",
      "category": "medium"
    },
    {
      "id": "jio-medium-719-3",
      "price": 719,
      "validity": "70 Days",
      "benefit": "2 GB/Day (140 GB) + Unlimited 5G Data + Unlimited Calls",
      "category": "medium",
      "tag": "Unlimited 5G"
    },
    {
      "id": "jio-medium-749-4",
      "price": 749,
      "validity": "72 Days",
      "benefit": "2 GB/Day + 20 GB Bonus Data (164 GB) + Unlimited Calls",
      "category": "medium"
    },
    {
      "id": "jio-medium-859-5",
      "price": 859,
      "validity": "84 Days",
      "benefit": "2 GB/Day (168 GB) + Unlimited 5G Data + Unlimited Calls",
      "category": "medium",
      "tag": "Unlimited 5G"
    },
    {
      "id": "jio-medium-889-6",
      "price": 889,
      "validity": "84 Days",
      "benefit": "1.5 GB/Day (126 GB) + Unlimited Calls + 100 SMS/Day",
      "category": "medium"
    },
    {
      "id": "jio-medium-899-7",
      "price": 899,
      "validity": "90 Days",
      "benefit": "2 GB/Day + 20 GB Bonus Data (200 GB) + Unlimited Calls",
      "category": "medium"
    },
    {
      "id": "jio-medium-999-8",
      "price": 999,
      "validity": "98 Days",
      "benefit": "2 GB/Day (196 GB) + Unlimited 5G Data + Unlimited Calls",
      "category": "medium",
      "tag": "Unlimited 5G"
    },
    {
      "id": "jio-annual-2025-0",
      "price": 2025,
      "validity": "200 Days",
      "benefit": "2.5 GB/Day (500 GB) + Unlimited 5G Data + Unlimited Calls",
      "category": "annual",
      "tag": "Unlimited 5G"
    },
    {
      "id": "jio-annual-3599-1",
      "price": 3599,
      "validity": "365 Days",
      "benefit": "2.5 GB/Day (912.5 GB) + Unlimited 5G Data + Unlimited Calls (1 Year)",
      "category": "annual",
      "tag": "1 Year 5G"
    },
    {
      "id": "jio-annual-3999-2",
      "price": 3999,
      "validity": "365 Days",
      "benefit": "2.5 GB/Day + FanCode Subscription + Unlimited 5G (1 Year)",
      "category": "annual",
      "tag": "1 Year OTT"
    }
  ],
  "Airtel": [
    {
      "id": "airtel-data-22-0",
      "price": 22,
      "validity": "1 Day",
      "benefit": "1 GB High-Speed 4G/5G Data Booster",
      "category": "data",
      "tag": "Short Data"
    },
    {
      "id": "airtel-data-26-1",
      "price": 26,
      "validity": "1 Day",
      "benefit": "1.5 GB High-Speed 4G/5G Data Add-on",
      "category": "data",
      "tag": "Short Data"
    },
    {
      "id": "airtel-data-33-2",
      "price": 33,
      "validity": "1 Day",
      "benefit": "2 GB High-Speed 4G/5G Data Pack",
      "category": "data",
      "tag": "Short Data"
    },
    {
      "id": "airtel-data-39-3",
      "price": 39,
      "validity": "3 Days",
      "benefit": "3 GB/Day (9 GB Total) High-Speed Data",
      "category": "data",
      "tag": "Short Data"
    },
    {
      "id": "airtel-data-49-4",
      "price": 49,
      "validity": "1 Day",
      "benefit": "Unlimited High-Speed Data for 1 Day",
      "category": "data",
      "tag": "Unlimited Data"
    },
    {
      "id": "airtel-data-77-5",
      "price": 77,
      "validity": "7 Days",
      "benefit": "5 GB High-Speed 4G/5G Data Pack",
      "category": "data",
      "tag": "Short Data"
    },
    {
      "id": "airtel-data-99-6",
      "price": 99,
      "validity": "2 Days",
      "benefit": "Unlimited High-Speed Data for 2 Days",
      "category": "data",
      "tag": "Unlimited Data"
    },
    {
      "id": "airtel-data-100-7",
      "price": 100,
      "validity": "30 Days",
      "benefit": "6 GB High-Speed Data Add-on (No Daily Limit)",
      "category": "data",
      "tag": "Long Data"
    },
    {
      "id": "airtel-data-161-8",
      "price": 161,
      "validity": "30 Days",
      "benefit": "12 GB High-Speed Data Pack for 30 Days",
      "category": "data",
      "tag": "Long Data"
    },
    {
      "id": "airtel-data-200-9",
      "price": 200,
      "validity": "28 Days",
      "benefit": "30 GB High-Speed Bulk Data Pack",
      "category": "data",
      "tag": "Long Data"
    },
    {
      "id": "airtel-data-361-10",
      "price": 361,
      "validity": "30 Days",
      "benefit": "50 GB High-Speed Bulk Data Pack",
      "category": "data",
      "tag": "Long Data"
    },
    {
      "id": "airtel-voice-185-0",
      "price": 185,
      "validity": "28 Days",
      "benefit": "Unlimited Local/STD Calls + 300 SMS (Voice Only)",
      "category": "voice",
      "tag": "Voice Only"
    },
    {
      "id": "airtel-voice-199-1",
      "price": 199,
      "validity": "28 Days",
      "benefit": "2 GB Total Data + Unlimited Calls + 300 SMS",
      "category": "voice",
      "tag": "Value Pack"
    },
    {
      "id": "airtel-voice-219-2",
      "price": 219,
      "validity": "28 Days",
      "benefit": "3 GB Total Data + Unlimited Calls + Free Hellotunes",
      "category": "voice"
    },
    {
      "id": "airtel-voice-469-3",
      "price": 469,
      "validity": "84 Days",
      "benefit": "Unlimited Voice Calls + 900 SMS (84 Days Voice Only)",
      "category": "voice",
      "tag": "Voice Only"
    },
    {
      "id": "airtel-voice-489-4",
      "price": 489,
      "validity": "77 Days",
      "benefit": "6 GB Total Data + Unlimited Calls + 77 Days Validity",
      "category": "voice"
    },
    {
      "id": "airtel-voice-1849-5",
      "price": 1849,
      "validity": "365 Days",
      "benefit": "Unlimited Calls + 3,600 SMS (365 Days 1 Year Voice Only)",
      "category": "voice",
      "tag": "1 Year Voice"
    },
    {
      "id": "airtel-voice-2249-6",
      "price": 2249,
      "validity": "365 Days",
      "benefit": "30 GB Total Data + Unlimited Calls + 365 Days Validity",
      "category": "voice",
      "tag": "1 Year Value"
    },
    {
      "id": "airtel-monthly-299-0",
      "price": 299,
      "validity": "28 Days",
      "benefit": "1 GB/Day (28 GB) + Unlimited Calls + 100 SMS/Day",
      "category": "monthly"
    },
    {
      "id": "airtel-monthly-349-1",
      "price": 349,
      "validity": "28 Days",
      "benefit": "1.5 GB/Day (42 GB) + Unlimited 5G Data + Unlimited Calls",
      "category": "monthly",
      "tag": "Unlimited 5G"
    },
    {
      "id": "airtel-monthly-379-2",
      "price": 379,
      "validity": "1 Month",
      "benefit": "2 GB/Day + Unlimited 5G Data + 1 Full Month Validity",
      "category": "monthly",
      "tag": "Unlimited 5G"
    },
    {
      "id": "airtel-monthly-399-3",
      "price": 399,
      "validity": "28 Days",
      "benefit": "2.5 GB/Day (70 GB) + Unlimited 5G Data + Unlimited Calls",
      "category": "monthly",
      "tag": "Unlimited 5G"
    },
    {
      "id": "airtel-monthly-429-4",
      "price": 429,
      "validity": "1 Month",
      "benefit": "2.5 GB/Day + Unlimited 5G Data + 1 Full Month Validity",
      "category": "monthly",
      "tag": "Unlimited 5G"
    },
    {
      "id": "airtel-monthly-449-5",
      "price": 449,
      "validity": "28 Days",
      "benefit": "Unlimited 4G+5G Data (Truly Unlimited) + Unlimited Calls",
      "category": "monthly",
      "tag": "Unlimited 4G/5G"
    },
    {
      "id": "airtel-medium-838-0",
      "price": 838,
      "validity": "56 Days",
      "benefit": "3 GB/Day (168 GB) + Amazon Prime Video + Unlimited 5G",
      "category": "medium",
      "tag": "Amazon Prime"
    },
    {
      "id": "airtel-medium-899-1",
      "price": 899,
      "validity": "84 Days",
      "benefit": "1.5 GB/Day (126 GB) + Unlimited Calls + 100 SMS/Day",
      "category": "medium"
    },
    {
      "id": "airtel-medium-979-2",
      "price": 979,
      "validity": "84 Days",
      "benefit": "2 GB/Day (168 GB) + SonyLIV Subscription + Unlimited 5G",
      "category": "medium",
      "tag": "SonyLIV"
    },
    {
      "id": "airtel-medium-1099-3",
      "price": 1099,
      "validity": "84 Days",
      "benefit": "Unlimited 4G+5G Data (84 Days) + Unlimited Calls",
      "category": "medium",
      "tag": "Unlimited 4G/5G"
    },
    {
      "id": "airtel-medium-1199-4",
      "price": 1199,
      "validity": "84 Days",
      "benefit": "2.5 GB/Day (210 GB) + Amazon Prime Video + Unlimited 5G",
      "category": "medium",
      "tag": "Amazon Prime"
    },
    {
      "id": "airtel-annual-3599-0",
      "price": 3599,
      "validity": "365 Days",
      "benefit": "2 GB/Day (730 GB) + Unlimited 5G Data + Unlimited Calls (1 Year)",
      "category": "annual",
      "tag": "1 Year 5G"
    },
    {
      "id": "airtel-annual-3999-1",
      "price": 3999,
      "validity": "365 Days",
      "benefit": "2.5 GB/Day (912.5 GB) + Disney+ Hotstar Mobile + Unlimited 5G",
      "category": "annual",
      "tag": "1 Year Hotstar"
    }
  ],
  "Vi": [
    {
      "id": "vi-data-22-0",
      "price": 22,
      "validity": "1 Day",
      "benefit": "1 GB High-Speed 4G Data Booster",
      "category": "data",
      "tag": "Short Data"
    },
    {
      "id": "vi-data-26-1",
      "price": 26,
      "validity": "1 Day",
      "benefit": "1.5 GB High-Speed 4G Data Add-on",
      "category": "data",
      "tag": "Short Data"
    },
    {
      "id": "vi-data-33-2",
      "price": 33,
      "validity": "2 Days",
      "benefit": "2 GB High-Speed 4G Data Pack",
      "category": "data",
      "tag": "Short Data"
    },
    {
      "id": "vi-data-35-3",
      "price": 35,
      "validity": "7 Days",
      "benefit": "1 GB Total Data + 2 OTT Subscriptions (7 Days)",
      "category": "data",
      "tag": "OTT Data"
    },
    {
      "id": "vi-data-105-4",
      "price": 105,
      "validity": "28 Days",
      "benefit": "Unlimited High-Speed Night Data (28 Days)",
      "category": "data",
      "tag": "Unlimited Data"
    },
    {
      "id": "vi-data-230-5",
      "price": 230,
      "validity": "28 Days",
      "benefit": "30 GB High-Speed Bulk Data Pack + OTT Pack",
      "category": "data",
      "tag": "Long Data"
    },
    {
      "id": "vi-data-1189-6",
      "price": 1189,
      "validity": "365 Days",
      "benefit": "50 GB Bulk Data for 365 Days (1 Year Validity)",
      "category": "data",
      "tag": "Annual Data"
    },
    {
      "id": "vi-voice-185-0",
      "price": 185,
      "validity": "28 Days",
      "benefit": "Unlimited Voice Calls + 300 SMS (Voice Only)",
      "category": "voice",
      "tag": "Voice Only"
    },
    {
      "id": "vi-voice-250-1",
      "price": 250,
      "validity": "28 Days",
      "benefit": "2 GB Total Data + Unlimited Calls + 300 SMS",
      "category": "voice",
      "tag": "Value Pack"
    },
    {
      "id": "vi-voice-325-2",
      "price": 325,
      "validity": "28 Days",
      "benefit": "10 GB Total Data + Unlimited Calls + Binge Benefits",
      "category": "voice"
    },
    {
      "id": "vi-voice-1849-3",
      "price": 1849,
      "validity": "365 Days",
      "benefit": "Unlimited Local/STD Calls + 3,600 SMS (365 Days 1 Year)",
      "category": "voice",
      "tag": "1 Year Voice"
    },
    {
      "id": "vi-voice-2249-4",
      "price": 2249,
      "validity": "365 Days",
      "benefit": "30 GB Total Data + Unlimited Calls (1 Year Validity)",
      "category": "voice",
      "tag": "1 Year Value"
    },
    {
      "id": "vi-monthly-340-0",
      "price": 340,
      "validity": "28 Days",
      "benefit": "1 GB/Day + 1 GB Bonus Data + Unlimited Calls",
      "category": "monthly"
    },
    {
      "id": "vi-monthly-349-1",
      "price": 349,
      "validity": "28 Days",
      "benefit": "1.5 GB/Day (42 GB) + Unlimited 5G Data + Unlimited Calls",
      "category": "monthly",
      "tag": "Unlimited 5G"
    },
    {
      "id": "vi-monthly-435-2",
      "price": 435,
      "validity": "28 Days",
      "benefit": "Unlimited 4G+5G Data (Binge All Night) + Unlimited Calls",
      "category": "monthly",
      "tag": "Unlimited 4G/5G"
    },
    {
      "id": "vi-medium-979-0",
      "price": 979,
      "validity": "84 Days",
      "benefit": "2 GB/Day (168 GB) + Vi Movies & TV + Unlimited Calls",
      "category": "medium"
    },
    {
      "id": "vi-annual-3599-0",
      "price": 3599,
      "validity": "365 Days",
      "benefit": "2 GB/Day (730 GB) + Unlimited 5G Data + Unlimited Calls (1 Year)",
      "category": "annual",
      "tag": "1 Year 5G"
    },
    {
      "id": "vi-annual-3999-1",
      "price": 3999,
      "validity": "365 Days",
      "benefit": "2 GB/Day (730 GB) + Disney+ Hotstar + OTTs + Unlimited Calls",
      "category": "annual",
      "tag": "1 Year OTT"
    },
    {
      "id": "vi-annual-4099-2",
      "price": 4099,
      "validity": "365 Days",
      "benefit": "Unlimited 4G+5G Truly Unlimited Data (365 Days) + Calls",
      "category": "annual",
      "tag": "1 Year Unlimited"
    }
  ],
  "BSNL": [
    {
      "id": "bsnl-data-19-0",
      "price": 19,
      "validity": "1 Day",
      "benefit": "2 GB High-Speed Data Voucher (1 Day)",
      "category": "data",
      "tag": "Short Data"
    },
    {
      "id": "bsnl-data-39-1",
      "price": 39,
      "validity": "1 Day",
      "benefit": "20 GB High-Speed Data Voucher (1 Day)",
      "category": "data",
      "tag": "20GB Booster"
    },
    {
      "id": "bsnl-data-58-2",
      "price": 58,
      "validity": "7 Days",
      "benefit": "8 GB High-Speed Data Pack (7 Days)",
      "category": "data",
      "tag": "Short Data"
    },
    {
      "id": "bsnl-data-49-3",
      "price": 49,
      "validity": "30 Days",
      "benefit": "10 GB High-Speed Data Voucher (30 Days)",
      "category": "data",
      "tag": "Long Data"
    },
    {
      "id": "bsnl-data-151-4",
      "price": 151,
      "validity": "30 Days",
      "benefit": "40 GB High-Speed Bulk Data (No Daily Limit)",
      "category": "data",
      "tag": "Long Data"
    },
    {
      "id": "bsnl-data-198-5",
      "price": 198,
      "validity": "30 Days",
      "benefit": "40 GB High-Speed Bulk Data Pack for 30 Days",
      "category": "data",
      "tag": "Long Data"
    },
    {
      "id": "bsnl-data-251-6",
      "price": 251,
      "validity": "28 Days",
      "benefit": "70 GB High-Speed Data with Zing Music App",
      "category": "data",
      "tag": "70GB Data"
    },
    {
      "id": "bsnl-voice-99-0",
      "price": 99,
      "validity": "14 Days",
      "benefit": "Unlimited Local/STD Calls (Any Network, 14 Days)",
      "category": "voice",
      "tag": "Voice Only"
    },
    {
      "id": "bsnl-voice-147-1",
      "price": 147,
      "validity": "24 Days",
      "benefit": "5 GB Total Data + Unlimited Calls (24 Days)",
      "category": "voice",
      "tag": "Value Pack"
    },
    {
      "id": "bsnl-voice-439-2",
      "price": 439,
      "validity": "80 Days",
      "benefit": "Unlimited Voice Calls + 300 SMS (80 Days SIM Validity)",
      "category": "voice",
      "tag": "Voice Only"
    },
    {
      "id": "bsnl-voice-1499-3",
      "price": 1499,
      "validity": "300 Days",
      "benefit": "32 GB Total Data + Unlimited Calls + 300 Days Validity",
      "category": "voice",
      "tag": "300 Days"
    },
    {
      "id": "bsnl-monthly-141-0",
      "price": 141,
      "validity": "30 Days",
      "benefit": "1.5 GB/Day (45 GB) + Unlimited Calls + 100 SMS/Day",
      "category": "monthly"
    },
    {
      "id": "bsnl-monthly-153-1",
      "price": 153,
      "validity": "24 Days",
      "benefit": "1 GB/Day (24 GB) + Unlimited Calls + 100 SMS/Day",
      "category": "monthly"
    },
    {
      "id": "bsnl-monthly-199-2",
      "price": 199,
      "validity": "28 Days",
      "benefit": "2 GB/Day (56 GB) + Unlimited Calls + 100 SMS/Day",
      "category": "monthly"
    },
    {
      "id": "bsnl-monthly-219-3",
      "price": 219,
      "validity": "28 Days",
      "benefit": "2 GB/Day (56 GB) + ₹10 Talktime + Unlimited Calls",
      "category": "monthly"
    },
    {
      "id": "bsnl-monthly-225-4",
      "price": 225,
      "validity": "28 Days",
      "benefit": "2.5 GB/Day (70 GB) + Unlimited Calls + 100 SMS/Day",
      "category": "monthly"
    },
    {
      "id": "bsnl-monthly-247-5",
      "price": 247,
      "validity": "30 Days",
      "benefit": "50 GB Bulk Data + Unlimited Calls + 100 SMS/Day",
      "category": "monthly",
      "tag": "50GB Bulk"
    },
    {
      "id": "bsnl-monthly-349-6",
      "price": 349,
      "validity": "28 Days",
      "benefit": "300 GB Bulk Data (Huge Data) + Unlimited Calls",
      "category": "monthly",
      "tag": "300GB Mega"
    },
    {
      "id": "bsnl-medium-347-0",
      "price": 347,
      "validity": "50 Days",
      "benefit": "2 GB/Day (100 GB) + Unlimited Calls + 50 Days Validity",
      "category": "medium"
    },
    {
      "id": "bsnl-medium-485-1",
      "price": 485,
      "validity": "72 Days",
      "benefit": "2 GB/Day (144 GB) + Unlimited Calls + 72 Days Validity",
      "category": "medium"
    },
    {
      "id": "bsnl-medium-599-2",
      "price": 599,
      "validity": "70 Days",
      "benefit": "3 GB/Day (210 GB) + Unlimited Calls + Zing Music",
      "category": "medium"
    },
    {
      "id": "bsnl-medium-997-3",
      "price": 997,
      "validity": "150 Days",
      "benefit": "2 GB/Day (300 GB) + Unlimited Calls + 150 Days Validity",
      "category": "medium",
      "tag": "150 Days"
    },
    {
      "id": "bsnl-annual-1999-0",
      "price": 1999,
      "validity": "330 Days",
      "benefit": "1.5 GB/Day (495 GB) + Unlimited Calls (330 Days Validity)",
      "category": "annual",
      "tag": "330 Days"
    },
    {
      "id": "bsnl-annual-2399-1",
      "price": 2399,
      "validity": "365 Days",
      "benefit": "2 GB/Day (730 GB) + Unlimited Calls (365 Days 1 Year)",
      "category": "annual",
      "tag": "1 Year 2GB/d"
    },
    {
      "id": "bsnl-annual-2449-2",
      "price": 2449,
      "validity": "365 Days",
      "benefit": "2 GB/Day (730 GB) + Entertainment Pack + 365 Days Calls",
      "category": "annual",
      "tag": "1 Year OTT"
    },
    {
      "id": "bsnl-annual-2799-3",
      "price": 2799,
      "validity": "365 Days",
      "benefit": "3 GB/Day (1,095 GB Total) + Unlimited Calls (1 Year)",
      "category": "annual",
      "tag": "1 Year 3GB/d"
    }
  ]
};

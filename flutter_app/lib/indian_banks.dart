import 'dart:convert';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:http/http.dart' as http;
import 'firebase_options.dart';

class IndianBankEntry {
  final String name;
  final String ifscPrefix;
  final String category;

  const IndianBankEntry(this.name, this.ifscPrefix, this.category);
}

const List<IndianBankEntry> kIndianBanks = [
  // All RBI-licensed Payments Banks
  IndianBankEntry('Airtel Payments Bank', 'AIRP', 'Payments Bank'),
  IndianBankEntry('India Post Payments Bank (IPPB)', 'IPOS', 'Payments Bank'),
  IndianBankEntry('Paytm Payments Bank', 'PYTM', 'Payments Bank'),
  IndianBankEntry('Fino Payments Bank', 'FINO', 'Payments Bank'),
  IndianBankEntry('Jio Payments Bank', 'JIOP', 'Payments Bank'),
  IndianBankEntry('NSDL Payments Bank', 'NSPB', 'Payments Bank'),

  // Public Sector Banks
  IndianBankEntry('State Bank of India (SBI)', 'SBIN', 'Public Sector'),
  IndianBankEntry('Punjab National Bank (PNB)', 'PUNB', 'Public Sector'),
  IndianBankEntry('Bank of Baroda (BOB)', 'BARB', 'Public Sector'),
  IndianBankEntry('Canara Bank', 'CNRB', 'Public Sector'),
  IndianBankEntry('Union Bank of India', 'UBIN', 'Public Sector'),
  IndianBankEntry('Bank of India (BOI)', 'BKID', 'Public Sector'),
  IndianBankEntry('Indian Bank', 'IDIB', 'Public Sector'),
  IndianBankEntry('Central Bank of India', 'CBIN', 'Public Sector'),
  IndianBankEntry('Indian Overseas Bank (IOB)', 'IOBA', 'Public Sector'),
  IndianBankEntry('UCO Bank', 'UCBA', 'Public Sector'),
  IndianBankEntry('Bank of Maharashtra', 'MAHB', 'Public Sector'),
  IndianBankEntry('Punjab & Sind Bank', 'PSIB', 'Public Sector'),

  // Private Sector Banks
  IndianBankEntry('HDFC Bank', 'HDFC', 'Private Sector'),
  IndianBankEntry('ICICI Bank', 'ICIC', 'Private Sector'),
  IndianBankEntry('Axis Bank', 'UTIB', 'Private Sector'),
  IndianBankEntry('Kotak Mahindra Bank', 'KKBK', 'Private Sector'),
  IndianBankEntry('IndusInd Bank', 'INDB', 'Private Sector'),
  IndianBankEntry('Yes Bank', 'YESB', 'Private Sector'),
  IndianBankEntry('IDFC FIRST Bank', 'IDFB', 'Private Sector'),
  IndianBankEntry('Federal Bank', 'FDRL', 'Private Sector'),
  IndianBankEntry('RBL Bank', 'RATN', 'Private Sector'),
  IndianBankEntry('Bandhan Bank', 'BDBL', 'Private Sector'),
  IndianBankEntry('IDBI Bank', 'IBKL', 'Private Sector'),
  IndianBankEntry('South Indian Bank', 'SIBL', 'Private Sector'),
  IndianBankEntry('Karur Vysya Bank', 'KVBL', 'Private Sector'),
  IndianBankEntry('City Union Bank', 'CIUB', 'Private Sector'),
  IndianBankEntry('Karnataka Bank', 'KARB', 'Private Sector'),
  IndianBankEntry('Tamilnad Mercantile Bank', 'TMBL', 'Private Sector'),
  IndianBankEntry('CSB Bank', 'CSBK', 'Private Sector'),
  IndianBankEntry('DCB Bank', 'DCBL', 'Private Sector'),
  IndianBankEntry('Jammu & Kashmir Bank', 'JAKA', 'Private Sector'),
  IndianBankEntry('Dhanlaxmi Bank', 'DLXB', 'Private Sector'),
  IndianBankEntry('Nainital Bank', 'NTBL', 'Private Sector'),
  IndianBankEntry('HSBC Bank India', 'HSBC', 'Private Sector'),
  IndianBankEntry('Standard Chartered Bank', 'SCBL', 'Private Sector'),
  IndianBankEntry('DBS Bank India', 'DBSS', 'Private Sector'),

  // Small Finance Banks
  IndianBankEntry('AU Small Finance Bank', 'AUBL', 'Small Finance Bank'),
  IndianBankEntry('Equitas Small Finance Bank', 'ESFB', 'Small Finance Bank'),
  IndianBankEntry('Ujjivan Small Finance Bank', 'UJVN', 'Small Finance Bank'),
  IndianBankEntry('Jana Small Finance Bank', 'JSFB', 'Small Finance Bank'),
  IndianBankEntry('Suryoday Small Finance Bank', 'SURY', 'Small Finance Bank'),
  IndianBankEntry('Utkarsh Small Finance Bank', 'UTKS', 'Small Finance Bank'),
  IndianBankEntry('ESAF Small Finance Bank', 'ESMF', 'Small Finance Bank'),
  IndianBankEntry('Fincare Small Finance Bank', 'FSFB', 'Small Finance Bank'),
  IndianBankEntry('North East Small Finance Bank', 'NESF', 'Small Finance Bank'),
  IndianBankEntry('Shivalik Small Finance Bank', 'SMCB', 'Small Finance Bank'),
  IndianBankEntry('Capital Small Finance Bank', 'CLBL', 'Small Finance Bank'),
  IndianBankEntry('Unity Small Finance Bank', 'UNBA', 'Small Finance Bank'),

  // Other / Rural
  IndianBankEntry('Gramin / Cooperative / Other Indian Bank', '', 'Other'),
];

const List<int> kWithdrawalPresets = [25, 50, 75, 100];
const double kWithdrawalTaxRate = 0.25;

class WithdrawalTaxBreakdown {
  final int netPayout;
  final double taxAmount;
  final double totalWalletDebit;

  const WithdrawalTaxBreakdown(this.netPayout, this.taxAmount, this.totalWalletDebit);
}

WithdrawalTaxBreakdown calcWithdrawalTaxBreakdown(int netPayout) {
  final clean = netPayout < 0 ? 0 : netPayout;
  final tax = double.parse((clean * kWithdrawalTaxRate).toStringAsFixed(2));
  final total = double.parse((clean + tax).toStringAsFixed(2));
  return WithdrawalTaxBreakdown(clean, tax, total);
}

String normalizeBankAccountKey(String accountNumber) {
  return accountNumber.trim().replaceAll(RegExp(r'[^A-Za-z0-9]'), '').toUpperCase();
}

bool isValidIfscFormat(String ifsc) {
  return RegExp(r'^[A-Z]{4}0[A-Z0-9]{6}$').hasMatch(ifsc.trim().toUpperCase());
}

class IfscLookupResult {
  final String bank;
  final String branch;
  final String city;
  final String state;
  const IfscLookupResult({
    required this.bank,
    required this.branch,
    required this.city,
    required this.state,
  });
}

Future<IfscLookupResult?> lookupIfscPublic(String ifsc) async {
  final clean = ifsc.trim().toUpperCase();
  if (!isValidIfscFormat(clean)) return null;
  try {
    final res = await http
        .get(Uri.parse('https://ifsc.razorpay.com/${Uri.encodeComponent(clean)}'))
        .timeout(const Duration(seconds: 5));
    if (res.statusCode != 200) return null;
    final data = jsonDecode(res.body);
    if (data is! Map) return null;
    return IfscLookupResult(
      bank: (data['BANK'] ?? '').toString(),
      branch: (data['BRANCH'] ?? '').toString(),
      city: (data['CITY'] ?? '').toString(),
      state: (data['STATE'] ?? '').toString(),
    );
  } catch (_) {
    return null;
  }
}

class BankLockCheckResult {
  final bool allowed;
  final String accountKey;
  final String? conflictMessage;

  const BankLockCheckResult({
    required this.allowed,
    required this.accountKey,
    this.conflictMessage,
  });
}

Future<BankLockCheckResult> checkAndClaimBankLock({
  required String uid,
  required String bankName,
  required String bankAccount,
  required String bankIfsc,
  required String bankHolder,
}) async {
  final key = normalizeBankAccountKey(bankAccount);
  if (key.length < 6) {
    return BankLockCheckResult(
      allowed: false,
      accountKey: key,
      conflictMessage: 'Valid bank account number daalein (min 6 digits).',
    );
  }
  final token = await FirebaseAuth.instance.currentUser?.getIdToken().catchError((_) => null);
  if (token == null || token.isEmpty) {
    return BankLockCheckResult(allowed: true, accountKey: key);
  }
  final base = '${OnlineEarningFirebaseOptions.rtdbBaseUrl}/earningPlatform/bankLocks/$key.json?auth=${Uri.encodeComponent(token)}';
  try {
    final res = await http.get(Uri.parse(base)).timeout(const Duration(seconds: 7));
    if (res.statusCode == 200) {
      final decoded = jsonDecode(res.body);
      if (decoded is Map) {
        final owner = (decoded['ownerUid'] ?? '').toString();
        if (owner.isNotEmpty && owner != uid) {
          return BankLockCheckResult(
            allowed: false,
            accountKey: key,
            conflictMessage:
                'Yeh Bank Account pehle hi kisi doosre account par withdrawal me use ho chuka hai. Har user ko apna alag Bank Account dalna zaroori hai.',
          );
        }
      }
    }
    await http
        .put(
          Uri.parse(base),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode({
            'ownerUid': uid,
            'bankName': bankName,
            'ifsc': bankIfsc.trim().toUpperCase(),
            'holder': bankHolder.trim(),
            'lockedAt': DateTime.now().millisecondsSinceEpoch,
          }),
        )
        .timeout(const Duration(seconds: 7));
  } catch (_) {}
  return BankLockCheckResult(allowed: true, accountKey: key);
}

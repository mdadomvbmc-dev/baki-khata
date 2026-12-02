const D = {
  bn: {
    app: 'বাকি খাতা', login: 'লগইন', signup: 'নতুন অ্যাকাউন্ট', email: 'ইমেইল', password: 'পাসওয়ার্ড',
    forgot: 'পাসওয়ার্ড ভুলে গেছেন?', reset_sent: 'রিসেট লিংক ইমেইলে পাঠানো হয়েছে', have_acc: 'অ্যাকাউন্ট আছে? লগইন করুন', no_acc: 'অ্যাকাউন্ট নেই? তৈরি করুন',
    e_cred: 'ইমেইল বা পাসওয়ার্ড ভুল', e_net: 'ইন্টারনেট সংযোগ নেই (প্রথমবার লগইনে নেট লাগবে)', e_email_used: 'এই ইমেইল আগে থেকেই আছে', e_weak: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষর দিন', e_fill: 'ইমেইল ও পাসওয়ার্ড দিন',
    nav_home: 'ড্যাশবোর্ড', nav_list: 'বাকি', nav_report: 'রিপোর্ট', nav_settings: 'সেটিংস',
    due: 'বাকি', paid: 'পরিশোধ', total_due: 'মোট বাকি', due_cust: 'বাকি কাস্টমার', month: 'মাস', given: 'এই মাসে বাকি দেওয়া', collected: 'এই মাসে আদায়',
    month_due_n: 'এই মাসে {n} জন কাস্টমারের বাকি আছে', top_debtors: 'সবচেয়ে বেশি বাকি', chart_trend: 'মাসভিত্তিক বাকি ও আদায় (শেষ ৬ মাস)', chart_ratio: 'বাকি বনাম পরিশোধ',
    no_data: 'কোনো তথ্য নেই', search: 'নাম বা নম্বর দিয়ে খুঁজুন', all_villages: 'সব গ্রাম', add: 'নতুন বাকি', edit: 'সম্পাদনা', name: 'কাস্টমারের নাম', phone: 'মোবাইল নম্বর', phone_opt: 'মোবাইল নম্বর (ঐচ্ছিক)',
    village: 'গ্রাম / এলাকা', amount: 'টাকার পরিমাণ', purpose: 'কিসের বাকি (ঐচ্ছিক)', note: 'নোট', date: 'তারিখ', save: 'সংরক্ষণ', cancel: 'বাতিল', delete: 'মুছুন', mark_paid: 'পরিশোধ হয়েছে', undo_paid: 'আবার বাকি করুন',
    confirm_del: 'এটি মুছে ফেলবেন?', saved: 'সংরক্ষিত হয়েছে', deleted: 'মুছে ফেলা হয়েছে', whatsapp: 'হোয়াটসঅ্যাপ', sms: 'এসএমএস', call: 'কল', copy: 'কপি', copied: 'মেসেজ কপি হয়েছে', message: 'মেসেজ', no_phone: 'নম্বর নেই',
    err_name: 'নাম লিখুন', err_amount: 'সঠিক টাকার পরিমাণ দিন', days: '{n} দিন', today_lbl: 'আজ', paid_on: 'পরিশোধ: {d}', total: 'মোট', items: '{n} টি',
    shop: 'দোকানের নাম', shop_ph: 'যেমন: সবুজ কম্পিউটার', default_msg: 'কাস্টমারকে পাঠানোর মেসেজ', defmsg: 'আসসালামু আলাইকুম {name}, {shop} এ আপনার {total} টাকা বাকি আছে ({days} দিন ধরে)। অনুগ্রহ করে দ্রুত পরিশোধ করুন। ধন্যবাদ।',
    msg_hint: 'ব্যবহার করুন: {name} {amount} {total} {days} {shop}', save_settings: 'সেটিংস সংরক্ষণ', lang: 'ভাষা', backup: 'ব্যাকআপ নিন', restore: 'ব্যাকআপ রিস্টোর', backup_hint: 'সব তথ্য একটি ফাইলে সংরক্ষণ হবে',
    restore_ok: '{n} টি তথ্য রিস্টোর হচ্ছে', restore_bad: 'ফাইলটি সঠিক নয়', restore_confirm: '{n} টি তথ্য রিস্টোর করবেন?', logout: 'লগআউট', update_check: 'আপডেট খুঁজুন', up_to_date: 'আপনি সর্বশেষ ভার্সনে আছেন', update_avail: 'নতুন আপডেট এসেছে', install: 'আপডেট ইনস্টল করুন',
    downloading: 'ডাউনলোড হচ্ছে…', update_fail: 'আপডেট ব্যর্থ হয়েছে', version: 'ভার্সন', native_only: 'শুধু অ্যাপে আপডেট করা যায়', later: 'পরে',
    report_title: 'বাকির রিপোর্ট', rp_period: 'সময়', rp_all: 'সব সময়', rp_month: 'নির্দিষ্ট মাস', rp_make: 'A4 PDF রিপোর্ট বানান', rp_busy: 'রিপোর্ট তৈরি হচ্ছে…', rp_done: 'রিপোর্ট তৈরি হয়েছে', rp_hint: 'রিপোর্টে: সারসংক্ষেপ, বাকির তালিকা, পরিশোধের তালিকা, গ্রামভিত্তিক হিসাব',
    online: 'অনলাইন', offline: 'অফলাইন', customers: 'কাস্টমার', due_list: 'বাকির তালিকা', paid_list: 'পরিশোধিত তালিকা', summary: 'সারসংক্ষেপ', village_wise: 'গ্রামভিত্তিক হিসাব', aging: 'কত দিন ধরে বাকি',
    d0_7: '০–৭ দিন', d8_30: '৮–৩০ দিন', d31_90: '৩১–৯০ দিন', d90p: '৯০+ দিন', page: 'পৃষ্ঠা', generated: 'তৈরির তারিখ', sr: 'ক্র.', entries_n: 'মোট এন্ট্রি', paid_total: 'মোট আদায়', no_village: 'গ্রাম নেই', due_amt: 'বাকি', paid_amt: 'আদায়', since: 'তারিখ', period: 'সময়কাল',
    part_pay: 'আংশিক পরিশোধ', pay_amt: 'কত টাকা পেলেন?', pay_left: 'বাকি থাকবে', pay_ok: 'পরিশোধ নিশ্চিত করুন', err_over: 'বাকির চেয়ে বেশি টাকা দেওয়া যাবে না', pay_full_hint: 'পুরো টাকা দিলে এন্ট্রি “পরিশোধ” হয়ে যাবে',
    cust_total: 'এই কাস্টমারের মোট বাকি', err_phone: 'সঠিক মোবাইল নম্বর দিন', err_big: 'টাকার পরিমাণ অনেক বেশি', pick_cust: 'আগের কাস্টমার', all_names: 'সব নাম দেখুন', hide_names: 'বন্ধ করুন', year: 'সাল',
    install_app: 'কম্পিউটারে অ্যাপ হিসেবে ইনস্টল করুন', install_short: 'ইনস্টল', installed_app: 'অ্যাপ হিসেবে চালু আছে ✓', install_hint: 'Chrome / Edge এ ঠিকানা বারের ডানে ইনস্টল আইকন বা মেনু (⋮) → “Install বাকি খাতা” চাপুন।',
    new_ver: 'নতুন ভার্সন এসেছে', reload: 'রিলোড', web_auto: 'ওয়েব ভার্সন নিজে নিজেই আপডেট হয়', web_checking: 'আপডেট খোঁজা হচ্ছে…', web_ver: 'ওয়েব', restore_skipped: '{n} টি ভুল এন্ট্রি বাদ দেওয়া হয়েছে', part_paid_toast: 'আংশিক পরিশোধ সংরক্ষিত হয়েছে', amt_words: 'টাকা'
  },
  en: {
    app: 'Baki Khata', login: 'Login', signup: 'Create account', email: 'Email', password: 'Password',
    forgot: 'Forgot password?', reset_sent: 'Reset link sent to your email', have_acc: 'Have an account? Login', no_acc: 'No account? Create one',
    e_cred: 'Wrong email or password', e_net: 'No internet (first login needs internet)', e_email_used: 'This email is already registered', e_weak: 'Password must be at least 6 characters', e_fill: 'Enter email and password',
    nav_home: 'Dashboard', nav_list: 'Dues', nav_report: 'Report', nav_settings: 'Settings',
    due: 'Due', paid: 'Paid', total_due: 'Total due', due_cust: 'Customers with due', month: 'Month', given: 'Credit given this month', collected: 'Collected this month',
    month_due_n: '{n} customers have dues this month', top_debtors: 'Highest dues', chart_trend: 'Monthly credit vs collection (last 6 months)', chart_ratio: 'Due vs paid',
    no_data: 'No data', search: 'Search by name or number', all_villages: 'All villages', add: 'New due', edit: 'Edit', name: 'Customer name', phone: 'Phone number', phone_opt: 'Phone number (optional)',
    village: 'Village / area', amount: 'Amount', purpose: 'Purpose (optional)', note: 'Note', date: 'Date', save: 'Save', cancel: 'Cancel', delete: 'Delete', mark_paid: 'Mark as paid', undo_paid: 'Mark as due again',
    confirm_del: 'Delete this entry?', saved: 'Saved', deleted: 'Deleted', whatsapp: 'WhatsApp', sms: 'SMS', call: 'Call', copy: 'Copy', copied: 'Message copied', message: 'Message', no_phone: 'No number',
    err_name: 'Enter a name', err_amount: 'Enter a valid amount', days: '{n} days', today_lbl: 'Today', paid_on: 'Paid: {d}', total: 'Total', items: '{n} items',
    shop: 'Shop name', shop_ph: 'e.g. Sabuj Computer', default_msg: 'Message to customer', defmsg: 'Hello {name}, you have {total} Taka due at {shop} ({days} days). Please pay soon. Thank you.',
    msg_hint: 'Use: {name} {amount} {total} {days} {shop}', save_settings: 'Save settings', lang: 'Language', backup: 'Backup', restore: 'Restore backup', backup_hint: 'All data is saved in one file',
    restore_ok: 'Restoring {n} entries', restore_bad: 'Invalid file', restore_confirm: 'Restore {n} entries?', logout: 'Logout', update_check: 'Check for update', up_to_date: 'You are on the latest version', update_avail: 'New update available', install: 'Install update',
    downloading: 'Downloading…', update_fail: 'Update failed', version: 'Version', native_only: 'Updates work in the app only', later: 'Later',
    report_title: 'Due report', rp_period: 'Period', rp_all: 'All time', rp_month: 'Specific month', rp_make: 'Create A4 PDF report', rp_busy: 'Creating report…', rp_done: 'Report created', rp_hint: 'Includes: summary, due list, paid list, village-wise totals',
    online: 'Online', offline: 'Offline', customers: 'Customers', due_list: 'Due list', paid_list: 'Paid list', summary: 'Summary', village_wise: 'Village-wise', aging: 'Age of dues',
    d0_7: '0–7 days', d8_30: '8–30 days', d31_90: '31–90 days', d90p: '90+ days', page: 'Page', generated: 'Generated', sr: 'No.', entries_n: 'Total entries', paid_total: 'Total collected', no_village: 'No village', due_amt: 'Due', paid_amt: 'Paid', since: 'Date', period: 'Period',
    part_pay: 'Partial payment', pay_amt: 'Amount received', pay_left: 'Remaining due', pay_ok: 'Confirm payment', err_over: 'Cannot be more than the due amount', pay_full_hint: 'Paying the full amount marks the entry as paid',
    cust_total: 'Total due of this customer', err_phone: 'Enter a valid phone number', err_big: 'Amount is too large', pick_cust: 'Previous customers', all_names: 'Show all names', hide_names: 'Hide', year: 'Year',
    install_app: 'Install as a desktop app', install_short: 'Install', installed_app: 'Running as an app ✓', install_hint: 'In Chrome / Edge click the install icon at the right of the address bar, or menu (⋮) → “Install Baki Khata”.',
    new_ver: 'A new version is ready', reload: 'Reload', web_auto: 'The web version updates itself', web_checking: 'Checking for update…', web_ver: 'web', restore_skipped: '{n} invalid entries skipped', part_paid_toast: 'Partial payment saved', amt_words: 'Taka'
  }
};
let lang = 'bn';
try { lang = localStorage.getItem('lang') || 'bn'; } catch { /* ignore */ }
export const getLang = () => lang;
export const setLang = (l) => { lang = l; try { localStorage.setItem('lang', l); } catch { /* ignore */ } document.documentElement.lang = l; };
export const t = (k, v = {}) => {
  let s = D[lang][k] ?? D.en[k] ?? k;
  for (const x in v) s = s.split('{' + x + '}').join(v[x]);
  return s;
};
export const LANG_KEYS = Object.keys(D.en);

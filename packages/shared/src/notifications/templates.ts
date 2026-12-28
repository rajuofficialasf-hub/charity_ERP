/**
 * Seed texts of the notification templates (docs/architecture/NOTIFICATIONS.md, "Templates"): the
 * Phase 1 events of its matrix, "Registration, accounts and security (Phase 1)" and "Projects,
 * assignment and consent (Phase 1)". Loaded into notification_templates by the base seed; officials
 * edit them later through the admin screens, each change a new version. Variables use {{name}};
 * numbers and dates are formatted with English digits before rendering. SMS texts carry no personal
 * data except the recipient's own code, and for a Qurbani donor what the donor must know of their
 * animal: its number, the spot and the volunteer's name, never the volunteer's mobile. An in-app text never names another person (only what
 * happened, the project and counts; docs/DECISION_LOG.md, the notifications decision of
 * 2026-10-18): emails to officials may. A variable may be bilingual data ({ bn, en }); it is shown
 * in the reader's language. Later phases add their keys here.
 */
export type NotificationChannel = 'in_app' | 'email' | 'sms';
export type Locale = 'bn' | 'en';

interface Text {
  subject?: string;
  title?: string;
  body: string;
}

export interface NotificationTemplateSeed {
  key: string;
  /** The name the admin screens show, for a notification with no title or subject of its own. */
  name?: Record<Locale, string>;
  variables: string[];
  channels: Partial<Record<NotificationChannel, Record<Locale, Text>>>;
}

const inApp = (bn: Text, en: Text) => ({ in_app: { bn, en } });

export const NOTIFICATION_TEMPLATES: NotificationTemplateSeed[] = [
  // ---- 4.1 Registration, accounts and security ----
  {
    key: 'otp_registration_sms',
    name: {
      bn: 'নিবন্ধনের মোবাইল যাচাই কোড',
      en: 'Mobile verification code for your registration',
    },
    variables: ['code', 'minutes'],
    channels: {
      sms: {
        bn: {
          body: 'আপনার নিবন্ধন যাচাই কোড {{code}}। কোডটি {{minutes}} মিনিট বৈধ। কাউকে জানাবেন না।',
        },
        en: {
          body: 'Your registration code is {{code}}. It is valid for {{minutes}} minutes. Do not share it.',
        },
      },
    },
  },
  {
    key: 'otp_registration_email',
    variables: ['code', 'minutes'],
    channels: {
      email: {
        bn: {
          subject: 'নিবন্ধনের ইমেইল যাচাই কোড',
          body: 'আপনার ইমেইল যাচাই কোড {{code}}। কোডটি {{minutes}} মিনিট বৈধ। আপনি নিবন্ধন না করে থাকলে এই ইমেইলটি উপেক্ষা করুন।',
        },
        en: {
          subject: 'Email verification code for your registration',
          body: 'Your email verification code is {{code}}. It is valid for {{minutes}} minutes. If you did not register, ignore this email.',
        },
      },
    },
  },
  {
    key: 'otp_password_reset',
    variables: ['code', 'minutes'],
    channels: {
      sms: {
        bn: {
          body: 'পাসওয়ার্ড রিসেট কোড {{code}}। কোডটি {{minutes}} মিনিট বৈধ। কাউকে জানাবেন না।',
        },
        en: {
          body: 'Your password reset code is {{code}}. It is valid for {{minutes}} minutes. Do not share it.',
        },
      },
      email: {
        bn: {
          subject: 'পাসওয়ার্ড রিসেট কোড',
          body: 'আপনার পাসওয়ার্ড রিসেট কোড {{code}}। কোডটি {{minutes}} মিনিট বৈধ। আপনি অনুরোধ না করে থাকলে এই ইমেইলটি উপেক্ষা করুন এবং দরকার হলে মনিটরিং টিমকে জানান।',
        },
        en: {
          subject: 'Password reset code',
          body: 'Your password reset code is {{code}}. It is valid for {{minutes}} minutes. If you did not ask for it, ignore this email and tell the Monitoring Team if needed.',
        },
      },
    },
  },
  {
    key: 'otp_contact_change',
    variables: ['code', 'minutes'],
    channels: {
      sms: {
        bn: {
          body: 'নতুন মোবাইল নম্বর যাচাই কোড {{code}}। কোডটি {{minutes}} মিনিট বৈধ। কাউকে জানাবেন না।',
        },
        en: {
          body: 'Your code for the new mobile number is {{code}}. It is valid for {{minutes}} minutes. Do not share it.',
        },
      },
      email: {
        bn: {
          subject: 'নতুন ইমেইল যাচাই কোড',
          body: 'আপনার নতুন ইমেইল যাচাই কোড {{code}}। কোডটি {{minutes}} মিনিট বৈধ। আপনি অনুরোধ না করে থাকলে এই ইমেইলটি উপেক্ষা করুন।',
        },
        en: {
          subject: 'Verification code for your new email',
          body: 'Your verification code for the new email is {{code}}. It is valid for {{minutes}} minutes. If you did not ask for it, ignore this email.',
        },
      },
    },
  },
  {
    // the set-password link of an official created by the admin
    key: 'staff_invitation',
    variables: ['name', 'job_id', 'link', 'hours'],
    channels: {
      email: {
        bn: {
          subject: 'CSS ERP-এ আপনার অ্যাকাউন্ট',
          body: 'আসসালামু আলাইকুম {{name}},\n\nচ্যারিটি এন্ড সোশ্যাল সার্ভিস ডিপার্টমেন্টের ERP-তে আপনার জন্য একটি অ্যাকাউন্ট তৈরি করা হয়েছে। আপনার Job ID: {{job_id}}\n\nনিচের লিঙ্কে গিয়ে পাসওয়ার্ড দিন। লিঙ্কটি {{hours}} ঘণ্টা বৈধ এবং একবারই ব্যবহার করা যাবে:\n{{link}}\n\nএরপর Job ID ও পাসওয়ার্ড দিয়ে লগিন করবেন। আপনি এই অ্যাকাউন্টের কথা না জানলে ইমেইলটি উপেক্ষা করুন।',
        },
        en: {
          subject: 'Your CSS ERP account',
          body: 'Assalamu alaikum {{name}},\n\nAn account has been created for you in the ERP of the Charity & Social Service Department. Your job ID: {{job_id}}\n\nOpen the link below and choose a password. The link is valid for {{hours}} hours and works once:\n{{link}}\n\nThen log in with your job ID and password. If you do not know about this account, ignore this email.',
        },
      },
    },
  },
  {
    key: 'registration_pending',
    variables: ['region_name'],
    channels: inApp(
      {
        title: 'নতুন নিবন্ধন অপেক্ষমাণ',
        body: '{{region_name}} থেকে একটি নতুন নিবন্ধন এসেছে। যাচাই করে অনুমোদন দিন।',
      },
      {
        title: 'New registration waiting',
        body: 'A new registration from {{region_name}} is waiting. Please review and approve.',
      },
    ),
  },
  {
    key: 'registration_correction_requested',
    variables: ['field_name', 'note'],
    channels: inApp(
      { title: 'নিবন্ধনে সংশোধন দরকার', body: '"{{field_name}}" সংশোধন করতে বলা হয়েছে: {{note}}' },
      {
        title: 'Correction needed in your registration',
        body: 'Please correct "{{field_name}}": {{note}}',
      },
    ),
  },
  {
    key: 'registration_approved',
    variables: [],
    channels: inApp(
      {
        title: 'নিবন্ধন অনুমোদিত',
        body: 'আপনার নিবন্ধন অনুমোদিত হয়েছে। এখন আপনি সিস্টেম ব্যবহার করতে পারবেন।',
      },
      {
        title: 'Registration approved',
        body: 'Your registration has been approved. You can now use the system.',
      },
    ),
  },
  {
    key: 'registration_rejected',
    variables: ['reason'],
    channels: inApp(
      { title: 'নিবন্ধন গৃহীত হয়নি', body: 'আপনার নিবন্ধন গৃহীত হয়নি। কারণ: {{reason}}' },
      {
        title: 'Registration not accepted',
        body: 'Your registration was not accepted. Reason: {{reason}}',
      },
    ),
  },
  {
    key: 'staff_registration_pending',
    variables: ['applicant_name'],
    channels: {
      ...inApp(
        {
          title: 'কর্মীর নিবন্ধন অপেক্ষমাণ',
          body: 'একজন কর্মী নিবন্ধন করেছেন। যাচাই করে অনুমোদন দিন।',
        },
        {
          title: 'Staff registration waiting',
          body: 'A staff member has registered. Please review and approve.',
        },
      ),
      email: {
        bn: {
          subject: 'কর্মীর নিবন্ধন অপেক্ষমাণ',
          body: '{{applicant_name}} কর্মী হিসেবে নিবন্ধন করেছেন। সিস্টেমে লগইন করে যাচাই ও অনুমোদন দিন।',
        },
        en: {
          subject: 'Staff registration waiting',
          body: '{{applicant_name}} has registered as staff. Please log in to review and approve.',
        },
      },
    },
  },
  {
    key: 'edit_request_submitted',
    variables: ['field_name'],
    channels: inApp(
      {
        title: 'প্রোফাইল সম্পাদনার অনুরোধ',
        body: 'একজন স্বেচ্ছাসেবক "{{field_name}}" বদলানোর অনুরোধ করেছেন।',
      },
      {
        title: 'Profile edit request',
        body: 'A volunteer asked to change "{{field_name}}".',
      },
    ),
  },
  {
    key: 'edit_request_approved',
    variables: ['field_name'],
    channels: inApp(
      { title: 'সম্পাদনার অনুরোধ অনুমোদিত', body: '"{{field_name}}" এখন বদলানো যাবে।' },
      { title: 'Edit request approved', body: 'You can now change "{{field_name}}".' },
    ),
  },
  {
    key: 'designation_changed',
    variables: ['designation'],
    channels: inApp(
      { title: 'পদবি বদলেছে', body: 'আপনার পদবি বদলানো হয়েছে: {{designation}}' },
      { title: 'Designation changed', body: 'Your designation is now {{designation}}.' },
    ),
  },
  {
    key: 'edit_request_closed',
    variables: ['field_name'],
    channels: inApp(
      {
        title: 'সম্পাদনার অনুরোধ বন্ধ',
        body: '"{{field_name}}" বদলানোর অনুরোধটি বন্ধ করা হয়েছে।',
      },
      { title: 'Edit request closed', body: 'Your request to change "{{field_name}}" was closed.' },
    ),
  },
  {
    key: 'role_changed',
    variables: ['role_name'],
    channels: inApp(
      {
        title: 'আপনার রোল বদলেছে',
        body: 'আপনার নতুন রোল: {{role_name}}। মেনু আর কাজের তালিকা এখন এই রোল অনুযায়ী।',
      },
      {
        title: 'Your role changed',
        body: 'Your new role: {{role_name}}. The menu and your work now follow this role.',
      },
    ),
  },
  {
    key: 'permission_changed',
    variables: ['summary'],
    channels: inApp(
      {
        title: 'আপনার অনুমতি পরিবর্তিত হয়েছে',
        body: 'আপনার ভূমিকা বা অনুমতিতে পরিবর্তন হয়েছে: {{summary}}',
      },
      { title: 'Your permissions changed', body: 'Your role or permissions changed: {{summary}}' },
    ),
  },
  {
    key: 'account_blocked',
    variables: [],
    channels: inApp(
      {
        title: 'অ্যাকাউন্ট ব্লক করা হয়েছে',
        body: 'আপনার অ্যাকাউন্ট ব্লক করা হয়েছে। বিস্তারিত জানতে আপনার রিজিওনাল প্রোগ্রাম ম্যানেজারের সাথে যোগাযোগ করুন।',
      },
      {
        title: 'Account blocked',
        body: 'Your account has been blocked. Contact your Regional Program Manager for details.',
      },
    ),
  },
  {
    key: 'account_unblocked',
    variables: [],
    channels: inApp(
      { title: 'অ্যাকাউন্ট আবার চালু', body: 'আপনার অ্যাকাউন্টের ব্লক তুলে নেওয়া হয়েছে।' },
      { title: 'Account unblocked', body: 'The block on your account has been lifted.' },
    ),
  },
  {
    key: 'session_revoked',
    variables: ['device_name'],
    channels: inApp(
      {
        title: 'একটি ডিভাইস থেকে লগআউট করা হয়েছে',
        body: '"{{device_name}}" ডিভাইসের সেশন একজন অফিসিয়াল বন্ধ করেছেন। সেটি আপনার না হলে আপনার রিজিওনাল প্রোগ্রাম ম্যানেজারকে জানান।',
      },
      {
        title: 'A device was logged out',
        body: 'An official ended the session on "{{device_name}}". If this was not your device, tell your Regional Program Manager.',
      },
    ),
  },
  {
    key: 'account_locked',
    variables: ['minutes'],
    channels: inApp(
      {
        title: 'অ্যাকাউন্ট সাময়িক বন্ধ',
        body: 'বারবার ভুল পাসওয়ার্ড দেওয়ায় আপনার অ্যাকাউন্ট {{minutes}} মিনিটের জন্য বন্ধ ছিল।',
      },
      {
        title: 'Account temporarily locked',
        body: 'Your account was locked for {{minutes}} minutes after repeated wrong passwords.',
      },
    ),
  },
  {
    key: 'security_lockout_alert',
    variables: ['count', 'date'],
    channels: {
      email: {
        bn: {
          subject: 'নিরাপত্তা সতর্কতা: অনেক অ্যাকাউন্ট লক',
          body: '{{date}} তারিখে {{count}} বার অ্যাকাউন্ট লক হয়েছে। অডিট লগ দেখে কারণ যাচাই করুন।',
        },
        en: {
          subject: 'Security alert: many account lockouts',
          body: 'There were {{count}} account lockouts on {{date}}. Please check the audit log for the cause.',
        },
      },
    },
  },
  {
    key: 'security_refresh_reuse',
    variables: ['user_name'],
    channels: {
      ...inApp(
        {
          title: 'নিরাপত্তা সতর্কতা',
          body: 'আপনার একটি সেশনের টোকেন আবার ব্যবহারের চেষ্টা হয়েছে, তাই সেই ডিভাইসের সেশন বন্ধ করা হয়েছে। আবার লগইন করুন এবং পাসওয়ার্ড বদলান।',
        },
        {
          title: 'Security alert',
          body: 'A token of one of your sessions was used again, so the session on that device was ended. Log in again and change your password.',
        },
      ),
      email: {
        bn: {
          subject: 'নিরাপত্তা সতর্কতা: টোকেন পুনর্ব্যবহার',
          body: '{{user_name}}-এর একটি রিফ্রেশ টোকেন আবার ব্যবহারের চেষ্টা হয়েছে। সেই সেশন বন্ধ করা হয়েছে; অডিট লগ দেখুন।',
        },
        en: {
          subject: 'Security alert: token reuse',
          body: 'A refresh token of {{user_name}} was used again. That session was ended; please check the audit log.',
        },
      },
    },
  },
  {
    key: 'handover_items_assigned',
    variables: ['from_name', 'count'],
    channels: {
      ...inApp(
        {
          title: 'হস্তান্তরিত কাজ',
          body: '{{count}}টি কাজ আপনাকে হস্তান্তর করা হয়েছে।',
        },
        {
          title: 'Handed-over work',
          body: '{{count}} items have been handed over to you.',
        },
      ),
      email: {
        bn: {
          subject: 'আপনাকে কাজ হস্তান্তর করা হয়েছে',
          body: '{{from_name}}-এর {{count}}টি কাজ আপনাকে দেওয়া হয়েছে। সিস্টেমে "আমার কাজ" দেখুন।',
        },
        en: {
          subject: 'Work has been handed over to you',
          body: '{{count}} items of {{from_name}} have been assigned to you. See "My Work" in the system.',
        },
      },
    },
  },
  {
    key: 'handover_completed',
    variables: ['count'],
    channels: inApp(
      {
        title: 'হস্তান্তর সম্পন্ন',
        body: 'একজন অফিসিয়ালের {{count}}টি কাজ হস্তান্তর হয়েছে এবং অ্যাকাউন্ট নিষ্ক্রিয় করা হয়েছে।',
      },
      {
        title: 'Handover completed',
        body: '{{count}} items of an official were handed over and the account was deactivated.',
      },
    ),
  },
  {
    key: 'system_owner_transferred',
    variables: ['previous_name', 'new_name'],
    channels: {
      ...inApp(
        {
          title: 'মেইন অ্যাডমিন বদল',
          body: 'মেইন অ্যাডমিনের দায়িত্ব অন্য একজনের কাছে গেছে।',
        },
        {
          title: 'Main Admin changed',
          body: 'The Main Admin role has moved to another person.',
        },
      ),
      email: {
        bn: {
          subject: 'মেইন অ্যাডমিন বদল',
          body: 'মেইন অ্যাডমিনের দায়িত্ব {{previous_name}} থেকে {{new_name}}-এর কাছে গেছে। আপনি এটি না করে থাকলে এখনই মনিটরিং টিমকে জানান।',
        },
        en: {
          subject: 'Main Admin changed',
          body: 'The Main Admin role moved from {{previous_name}} to {{new_name}}. If you did not do this, tell the Monitoring Team now.',
        },
      },
    },
  },
  // ---- 4.2 Projects, assignment and consent ----
  {
    key: 'project_activated',
    variables: ['project_name'],
    channels: inApp(
      { title: 'প্রকল্প চালু হয়েছে', body: '"{{project_name}}" প্রকল্প চালু হয়েছে।' },
      { title: 'Project activated', body: 'The project "{{project_name}}" is now active.' },
    ),
  },
  {
    key: 'project_assignment',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'নতুন প্রকল্পে আমন্ত্রণ',
        body: 'আপনাকে "{{project_name}}" প্রকল্পে যুক্ত করা হয়েছে। নিয়মগুলো পড়ে সম্মতি দিন।',
      },
      {
        title: 'Invitation to a project',
        body: 'You have been added to the project "{{project_name}}". Please read the rules and give your consent.',
      },
    ),
  },
  {
    key: 'project_consent_result',
    variables: ['project_name', 'result'],
    channels: inApp(
      {
        title: 'প্রকল্পে সম্মতির ফল',
        body: '"{{project_name}}" প্রকল্পে একজন স্বেচ্ছাসেবক {{result}}।',
      },
      {
        title: 'Project consent result',
        body: 'A volunteer has {{result}} the project "{{project_name}}".',
      },
    ),
  },
  {
    key: 'team_member_added',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'টিমে যুক্ত হয়েছেন',
        body: 'আপনাকে "{{project_name}}" প্রকল্পের একটি টিমে যুক্ত করা হয়েছে।',
      },
      {
        title: 'Added to a team',
        body: 'You have been added to a team for "{{project_name}}".',
      },
    ),
  },
  {
    key: 'deadline_extended',
    variables: ['project_name', 'new_date'],
    channels: inApp(
      {
        title: 'আবেদনের সময় বাড়ানো হয়েছে',
        body: '"{{project_name}}" প্রকল্পে আবেদনের শেষ তারিখ বাড়িয়ে {{new_date}} করা হয়েছে।',
      },
      {
        title: 'Application deadline extended',
        body: 'The application deadline of "{{project_name}}" is now {{new_date}}.',
      },
    ),
  },
  {
    key: 'project_closing',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'প্রকল্প সমাপ্তির পথে',
        body: '"{{project_name}}" প্রকল্পে নতুন আবেদন বন্ধ; চলমান কাজ শেষ করুন।',
      },
      {
        title: 'Project is closing',
        body: 'New applications for "{{project_name}}" have stopped; please finish the open work.',
      },
    ),
  },
  {
    key: 'project_closed',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'প্রকল্প বন্ধ হয়েছে',
        body: '"{{project_name}}" প্রকল্প বন্ধ হয়েছে। এখন শুধু ফলো-আপ যোগ করা যাবে।',
      },
      {
        title: 'Project closed',
        body: 'The project "{{project_name}}" is closed. Only follow-ups can be added now.',
      },
    ),
  },
  {
    key: 'project_reopened',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'প্রকল্প আবার খোলা হয়েছে',
        body: '"{{project_name}}" প্রকল্প আবার খোলা হয়েছে। কারণ প্রকল্পের পাতায় দেখুন।',
      },
      {
        title: 'Project reopened',
        body: 'The project "{{project_name}}" has been reopened. See the project page for the reason.',
      },
    ),
  },
  {
    key: 'project_grant_changed',
    variables: ['project_name', 'summary'],
    channels: inApp(
      {
        title: 'প্রকল্পে অনুমতি পরিবর্তন',
        body: '"{{project_name}}" প্রকল্পে আপনার অনুমতি পরিবর্তিত হয়েছে: {{summary}}',
      },
      {
        title: 'Project permission changed',
        body: 'Your permissions on "{{project_name}}" changed: {{summary}}',
      },
    ),
  },
  // ---- 4.5 Operations alerts from launch ----
  {
    key: 'ops_alert',
    variables: ['count'],
    channels: inApp(
      {
        title: 'বার্তা পাঠানো যায়নি',
        body: '{{count}}টি ইমেইল বা SMS বারবার চেষ্টার পরও পাঠানো যায়নি। ডেলিভারির পাতায় কারণ দেখুন।',
      },
      {
        title: 'Messages could not be sent',
        body: '{{count}} emails or SMS could not be sent after repeated tries. See the deliveries page for the cause.',
      },
    ),
  },
  {
    key: 'ops_check',
    name: { bn: 'সার্ভারের সমস্যা', en: 'Server problem' },
    variables: ['problem'],
    channels: {
      ...inApp(
        {
          title: 'সার্ভারে সমস্যা ধরা পড়েছে',
          body: '{{problem}} সমস্যা চলতে থাকলে 6 ঘণ্টা পরপর আবার জানানো হবে।',
        },
        {
          title: 'Server problem found',
          body: '{{problem}} While it lasts, it is told again every 6 hours.',
        },
      ),
      email: {
        bn: {
          subject: 'CSS ERP: সার্ভারে সমস্যা',
          body: '{{problem}} সমস্যা চলতে থাকলে 6 ঘণ্টা পরপর আবার ইমেইল আসবে। কী করতে হবে, RUNBOOK-এর প্রথম অংশে লেখা আছে।',
        },
        en: {
          subject: 'CSS ERP: server problem',
          body: '{{problem}} While it lasts, another email follows every 6 hours. What to do is in section 1 of the RUNBOOK.',
        },
      },
    },
  },
  // ---- 4.3 Applications ----
  {
    key: 'application_submitted',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'নতুন আবেদন এসেছে',
        body: '"{{project_name}}" প্রকল্পে নতুন আবেদন এসেছে। রিভিউ করুন।',
      },
      {
        title: 'New application',
        body: 'A new application has arrived in the project "{{project_name}}". Please review it.',
      },
    ),
  },
  {
    key: 'application_reviewed',
    variables: ['project_name'],
    channels: {
      ...inApp(
        {
          title: 'অনুমোদনের অপেক্ষায় আবেদন',
          body: '"{{project_name}}" প্রকল্পে একটি আবেদন রিভিউ শেষে অনুমোদনের অপেক্ষায় আছে।',
        },
        {
          title: 'Application awaiting approval',
          body: 'An application in the project "{{project_name}}" has been reviewed and awaits approval.',
        },
      ),
      email: {
        bn: {
          subject: 'অনুমোদনের অপেক্ষায় আবেদন: {{project_name}}',
          body: '"{{project_name}}" প্রকল্পে একটি আবেদন রিভিউ শেষে অনুমোদনের অপেক্ষায় আছে। সিস্টেমে ঢুকে সিদ্ধান্ত দিন।',
        },
        en: {
          subject: 'Application awaiting approval: {{project_name}}',
          body: 'An application in the project "{{project_name}}" has been reviewed and awaits approval. Sign in to decide.',
        },
      },
    },
  },
  {
    key: 'application_approved',
    variables: ['project_name', 'app_no'],
    channels: inApp(
      {
        title: 'আবেদন অনুমোদিত',
        body: '"{{project_name}}" প্রকল্পে আপনার আবেদন {{app_no}} অনুমোদিত হয়েছে।',
      },
      {
        title: 'Application approved',
        body: 'Your application {{app_no}} in the project "{{project_name}}" has been approved.',
      },
    ),
  },
  {
    key: 'application_rejected',
    variables: ['project_name', 'app_no', 'message'],
    channels: inApp(
      {
        title: 'আবেদন গৃহীত হয়নি',
        body: '"{{project_name}}" প্রকল্পে আপনার আবেদন {{app_no}} এবার গৃহীত হয়নি। {{message}}',
      },
      {
        title: 'Application not accepted',
        body: 'Your application {{app_no}} in the project "{{project_name}}" was not accepted this time. {{message}}',
      },
    ),
  },
  {
    key: 'application_waitlisted',
    variables: ['project_name', 'app_no'],
    channels: inApp(
      {
        title: 'আবেদন অপেক্ষমাণ তালিকায়',
        body: '"{{project_name}}" প্রকল্পে আপনার আবেদন {{app_no}} এখন অপেক্ষমাণ তালিকায় আছে। সুযোগ এলে অফিস অনুমোদন দেবে, তখন জানানো হবে।',
      },
      {
        title: 'Application on the waitlist',
        body: 'Your application {{app_no}} in the project "{{project_name}}" is now on the waitlist. When a place opens, the office will approve it and you will be told.',
      },
    ),
  },
  {
    key: 'application_transferred',
    variables: ['project_name', 'count'],
    channels: inApp(
      {
        title: 'আবেদন আপনার দায়িত্বে এসেছে',
        body: '"{{project_name}}" প্রকল্পের {{count}}টি আবেদন এখন আপনার দায়িত্বে। "আমার আবেদন"-এ দেখুন।',
      },
      {
        title: 'Applications handed to you',
        body: '{{count}} applications of the project "{{project_name}}" are now yours. See them in "My applications".',
      },
    ),
  },
  {
    key: 'application_transferred_away',
    variables: ['project_name', 'count'],
    channels: inApp(
      {
        title: 'আবেদন অন্য স্বেচ্ছাসেবকের দায়িত্বে',
        body: '"{{project_name}}" প্রকল্পে আপনার {{count}}টি আবেদন অফিস অন্য একজন স্বেচ্ছাসেবকের দায়িত্বে দিয়েছে।',
      },
      {
        title: 'Applications handed to another volunteer',
        body: 'The office handed {{count}} of your applications in the project "{{project_name}}" to another volunteer.',
      },
    ),
  },
  {
    key: 'field_unlocked',
    variables: ['project_name', 'app_no', 'field_name'],
    channels: inApp(
      {
        title: 'উত্তর সংশোধনের জন্য খোলা হয়েছে',
        body: '"{{project_name}}" প্রকল্পে আপনার আবেদন {{app_no}}-এর "{{field_name}}" উত্তরটি সংশোধনের জন্য খোলা হয়েছে। আবেদনটি খুলে নতুন উত্তর দিন।',
      },
      {
        title: 'An answer is open for correction',
        body: 'The answer "{{field_name}}" of your application {{app_no}} in the project "{{project_name}}" is open for correction. Open the application and give the new answer.',
      },
    ),
  },
  {
    key: 'field_updated',
    variables: ['project_name', 'app_no', 'field_name'],
    channels: inApp(
      {
        title: 'নতুন উত্তর যাচাইয়ের অপেক্ষায়',
        body: '"{{project_name}}" প্রকল্পে আবেদন {{app_no}}-এ আপনার খোলা "{{field_name}}" উত্তরের নতুন মান এসেছে। যাচাই করে গ্রহণ করুন বা ফেরত দিন।',
      },
      {
        title: 'A new answer awaits verification',
        body: 'A new value came for the answer "{{field_name}}" you opened on application {{app_no}} in the project "{{project_name}}". Verify it and accept it or send it back.',
      },
    ),
  },
  {
    key: 'field_refused',
    variables: ['project_name', 'app_no', 'field_name', 'message'],
    channels: inApp(
      {
        title: 'নতুন উত্তর ফেরত এসেছে',
        body: '"{{project_name}}" প্রকল্পে আবেদন {{app_no}}-এর "{{field_name}}" উত্তরের নতুন মান অফিস ফেরত দিয়েছে, আগের উত্তরই থাকছে। {{message}}',
      },
      {
        title: 'Your new answer was sent back',
        body: 'The office sent back the new value of the answer "{{field_name}}" of application {{app_no}} in the project "{{project_name}}"; the earlier answer stays. {{message}}',
      },
    ),
  },
  {
    key: 'application_reopened',
    variables: ['project_name', 'app_no'],
    channels: inApp(
      {
        title: 'আবেদন আবার বিবেচনায়',
        body: '"{{project_name}}" প্রকল্পে আপনার আবেদন {{app_no}} আবার বিবেচনা করা হচ্ছে।',
      },
      {
        title: 'Application reconsidered',
        body: 'Your application {{app_no}} in the project "{{project_name}}" is being considered again.',
      },
    ),
  },
  {
    // to the family's দায়ী and the volunteer who brought the application
    key: 'classes_started',
    variables: ['project_name', 'app_no'],
    channels: inApp(
      {
        title: 'দাওয়াহ ক্লাসের দায়ী ঠিক হয়েছে',
        body: '"{{project_name}}" প্রকল্পে আবেদন {{app_no}}-এর পরিবারের দাওয়াহ ক্লাসের জন্য দায়ী ঠিক করা হয়েছে।',
      },
      {
        title: 'A দায়ী is set for the dawah classes',
        body: 'A দায়ী is set for the dawah classes of the family of application {{app_no}} in the project "{{project_name}}".',
      },
    ),
  },
  {
    key: 'exam_results',
    variables: ['project_name', 'app_no'],
    channels: inApp(
      {
        title: 'সমাপনী পরীক্ষার ফল লেখা হয়েছে',
        body: '"{{project_name}}" প্রকল্পে আবেদন {{app_no}}-এর পরিবারের সমাপনী পরীক্ষার ফল লেখা হয়েছে। দুই পরীক্ষার ফল আবেদনে পাশাপাশি দেখা যাবে।',
      },
      {
        title: 'A final exam result is in',
        body: 'A final exam result of the family of application {{app_no}} in the project "{{project_name}}" is in. The results of both exams show side by side on the application.',
      },
    ),
  },
  {
    // to the volunteer who brought the application, who helps with the purchase and its evidence
    key: 'support_paid',
    variables: ['project_name', 'app_no'],
    channels: inApp(
      {
        title: 'সহায়তার টাকা পাঠানো হয়েছে',
        body: '"{{project_name}}" প্রকল্পে আবেদন {{app_no}}-এর উপকারভোগীকে সহায়তার টাকা পাঠানো হয়েছে। উপকরণ কেনার পর প্লেকার্ডের ছবি আর ভাউচার জমা দিন।',
      },
      {
        title: 'Support money sent',
        body: 'The support money for the beneficiary of application {{app_no}} in the project "{{project_name}}" has been sent. Once the materials are bought, send the placard photo and the vouchers.',
      },
    ),
  },
  {
    // to the Finance Team, for the accounts
    key: 'support_paid_office',
    variables: ['project_name', 'app_no'],
    channels: inApp(
      {
        title: 'উপকারভোগীর সহায়তার টাকা পাঠানো হয়েছে',
        body: '"{{project_name}}" প্রকল্পে আবেদন {{app_no}}-এর উপকারভোগীর সহায়তার টাকা পাঠানো হয়েছে। তারিখ আর ট্রানজেকশন আইডি প্রকল্পের হিসাবে দেখুন।',
      },
      {
        title: 'Beneficiary support payment recorded',
        body: 'The support payment for the beneficiary of application {{app_no}} on the project "{{project_name}}" has been recorded. The date and the transaction id are on the project\'s account.',
      },
    ),
  },
  {
    // to the volunteer who brought an application whose work is paid ahead
    key: 'advance_sent',
    variables: ['project_name', 'app_no'],
    channels: inApp(
      {
        title: 'অগ্রিম টাকা পাঠানো হয়েছে',
        body: '"{{project_name}}" প্রকল্পে আবেদন {{app_no}}-এর কাজের জন্য অগ্রিম টাকা পাঠানো হয়েছে। অঙ্ক আর তারিখ আবেদনে দেখুন, তারপর কাজের অগ্রগতি আর খরচের ভাউচার জমা দিন।',
      },
      {
        title: 'Advance sent',
        body: 'An advance has been sent for the work of application {{app_no}} in the project "{{project_name}}". The amount and the date are on the application. Post the progress of the work and send the vouchers of what you spend.',
      },
    ),
  },
  {
    // to the officials who verify the evidence
    key: 'vouchers_submitted',
    variables: ['project_name', 'app_no'],
    channels: inApp(
      {
        title: 'কেনাকাটার প্রমাণ জমা হয়েছে',
        body: '"{{project_name}}" প্রকল্পে আবেদন {{app_no}}-এর প্লেকার্ডের ছবি আর ভাউচার জমা হয়েছে। যাচাই করে দিন।',
      },
      {
        title: 'Purchase evidence sent',
        body: 'The placard photo and the vouchers of application {{app_no}} on the project "{{project_name}}" have been sent. Please verify them.',
      },
    ),
  },
  {
    // to the officials who verify the vouchers of a tube well, once its work is done
    key: 'statement_submitted',
    variables: ['project_name', 'app_no'],
    channels: inApp(
      {
        title: 'খরচের ভাউচার জমা হয়েছে',
        body: '"{{project_name}}" প্রকল্পে আবেদন {{app_no}}-এর কাজ শেষ, ভাউচারও জমা হয়েছে। ভাউচারগুলো যাচাই করে দিন।',
      },
      {
        title: 'Vouchers of the work sent',
        body: 'The work of application {{app_no}} on the project "{{project_name}}" is done and its vouchers are in. Please verify them.',
      },
    ),
  },
  {
    // to the person who sent the placard
    key: 'placard_returned',
    variables: ['project_name', 'app_no', 'message'],
    channels: inApp(
      {
        title: 'প্লেকার্ডের ছবি আবার দিতে হবে',
        body: '"{{project_name}}" প্রকল্পে আবেদন {{app_no}}-এর প্লেকার্ড অফিস ফেরত পাঠিয়েছে। কারণ: {{message}}',
      },
      {
        title: 'Placard sent back',
        body: 'The office sent back the placard of application {{app_no}} on the project "{{project_name}}". Please send a new one. Reason: {{message}}',
      },
    ),
  },
  {
    // to the person who sent the voucher
    key: 'voucher_returned',
    variables: ['project_name', 'app_no', 'message'],
    channels: inApp(
      {
        title: 'একটি ভাউচার আবার দিতে হবে',
        body: '"{{project_name}}" প্রকল্পে আবেদন {{app_no}}-এর একটি ভাউচার অফিস ফেরত পাঠিয়েছে। কারণ: {{message}}',
      },
      {
        title: 'Voucher sent back',
        body: 'The office sent back a voucher of application {{app_no}} on the project "{{project_name}}". Please send it again. Reason: {{message}}',
      },
    ),
  },
  {
    // to the volunteer who brought the application
    key: 'application_completed',
    variables: ['project_name', 'app_no'],
    channels: inApp(
      {
        title: 'আবেদনের কাজ শেষ হয়েছে',
        body: '"{{project_name}}" প্রকল্পে আবেদন {{app_no}}-এর কাজ শেষ হয়েছে। জাযাকাল্লাহু খাইরান।',
      },
      {
        title: 'Application completed',
        body: 'The work of application {{app_no}} on the project "{{project_name}}" is complete. Thank you.',
      },
    ),
  },
  // ---- 4.7 Media Team: the work by its title and project, never the beneficiary ----
  {
    key: 'media_referral_new',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'নতুন মিডিয়া রেফারেল',
        body: '"{{project_name}}" প্রকল্প থেকে একটি আবেদন মিডিয়া টিমে পাঠানো হয়েছে। খুলে দেখে সিদ্ধান্ত দিন।',
      },
      {
        title: 'A new media referral',
        body: 'An application of the project "{{project_name}}" was referred to the Media Team. Open it and decide.',
      },
    ),
  },
  {
    key: 'media_referral_decided',
    variables: ['project_name', 'result'],
    channels: inApp(
      {
        title: 'মিডিয়া টিমের সিদ্ধান্ত',
        body: '"{{project_name}}" প্রকল্পের যে আবেদন আপনি মিডিয়া টিমে পাঠিয়েছিলেন, তার সিদ্ধান্ত: {{result}}।',
      },
      {
        title: "The Media Team's decision",
        body: 'The application of the project "{{project_name}}" you referred to the Media Team: {{result}}.',
      },
    ),
  },
  {
    key: 'media_member_added',
    variables: ['work_title', 'project_name'],
    channels: inApp(
      {
        title: 'নতুন মিডিয়া কাজে যুক্ত হয়েছেন',
        body: '"{{project_name}}" প্রকল্পের "{{work_title}}" কাজে আপনাকে যুক্ত করা হয়েছে। আপনার ভূমিকা দেখে কাজ শুরু করুন।',
      },
      {
        title: 'You were added to a media work',
        body: 'You were added to the work "{{work_title}}" of the project "{{project_name}}". See your role and start.',
      },
    ),
  },
  {
    key: 'media_review_waiting',
    variables: ['work_title', 'project_name'],
    channels: inApp(
      {
        title: 'চূড়ান্ত পর্যালোচনার অপেক্ষায়',
        body: '"{{project_name}}" প্রকল্পের "{{work_title}}" কাজটি প্রকাশের জন্য প্রস্তুত। চূড়ান্ত পর্যালোচনা দিন।',
      },
      {
        title: 'Waiting for the final review',
        body: 'The work "{{work_title}}" of the project "{{project_name}}" is ready to publish. Give the final review.',
      },
    ),
  },
  {
    key: 'media_published',
    variables: ['work_title', 'project_name'],
    channels: inApp(
      {
        title: 'মিডিয়া কাজ প্রকাশিত হয়েছে',
        body: '"{{project_name}}" প্রকল্প থেকে আপনার পাঠানো আবেদনের মিডিয়া কাজ "{{work_title}}" প্রকাশিত হয়েছে।',
      },
      {
        title: 'A media work was published',
        body: 'The media work "{{work_title}}" of the application you referred from the project "{{project_name}}" was published.',
      },
    ),
  },
  // ---- distribution: the packages sent to a volunteer and their receipt ----
  {
    key: 'issue_raised',
    variables: ['project_name', 'app_no'],
    channels: inApp(
      {
        title: 'নতুন সমস্যা',
        body: '"{{project_name}}" প্রকল্পে একটি সমস্যা জানানো হয়েছে। আবেদন নম্বর: {{app_no}}',
      },
      {
        title: 'New issue',
        body: 'An issue was raised on the project "{{project_name}}". Application number: {{app_no}}',
      },
    ),
  },
  {
    key: 'issue_assigned',
    variables: ['project_name', 'app_no'],
    channels: {
      ...inApp(
        {
          title: 'একটি সমস্যার দায়িত্ব আপনার',
          body: '"{{project_name}}" প্রকল্পের একটি সমস্যা সমাধানের দায়িত্ব আপনাকে দেওয়া হয়েছে। আবেদন নম্বর: {{app_no}}',
        },
        {
          title: 'An issue was assigned to you',
          body: 'You were given an issue of the project "{{project_name}}" to solve. Application number: {{app_no}}',
        },
      ),
      email: {
        bn: {
          subject: 'একটি সমস্যার দায়িত্ব আপনার',
          body: '"{{project_name}}" প্রকল্পের একটি সমস্যা সমাধানের দায়িত্ব আপনাকে দেওয়া হয়েছে। আবেদন নম্বর: {{app_no}}। বিস্তারিত ERP-তে দেখুন।',
        },
        en: {
          subject: 'An issue was assigned to you',
          body: 'You were given an issue of the project "{{project_name}}" to solve. Application number: {{app_no}}. See the details in the ERP.',
        },
      },
    },
  },
  {
    key: 'issue_resolved',
    variables: ['project_name', 'app_no'],
    channels: inApp(
      {
        title: 'সমস্যার সমাধান হয়েছে',
        body: '"{{project_name}}" প্রকল্পের একটি সমস্যার সমাধান লেখা হয়েছে। আবেদন নম্বর: {{app_no}}',
      },
      {
        title: 'Issue resolved',
        body: 'An issue of the project "{{project_name}}" was resolved. Application number: {{app_no}}',
      },
    ),
  },
  {
    key: 'issue_reopened',
    variables: ['project_name', 'app_no'],
    channels: inApp(
      {
        title: 'সমস্যা আবার খোলা হয়েছে',
        body: '"{{project_name}}" প্রকল্পের একটি সমস্যা আবার খোলা হয়েছে। আবেদন নম্বর: {{app_no}}',
      },
      {
        title: 'Issue opened again',
        body: 'An issue of the project "{{project_name}}" was opened again. Application number: {{app_no}}',
      },
    ),
  },
  {
    // to the paid volunteer or the Local দায়ী the houses were given to
    key: 'workers_assigned',
    variables: ['project_name', 'quantity'],
    channels: inApp(
      {
        title: 'কাজ আপনাকে দেওয়া হয়েছে',
        body: '"{{project_name}}" প্রকল্পের {{quantity}}টি আবেদনের কাজ আপনাকে দেওয়া হয়েছে।',
      },
      {
        title: 'You have been given work',
        body: 'You have been given the work of {{quantity}} application(s) of the project "{{project_name}}".',
      },
    ),
  },
  {
    key: 'donor_pre_notification',
    name: { bn: 'ডোনারকে কোরবানির আগাম বার্তা', en: 'Qurbani pre-notification to a donor' },
    variables: [
      'project_name',
      'donor_name',
      'animal',
      'share_text',
      'spot',
      'volunteer_name',
      'contact_phone',
    ],
    channels: {
      email: {
        bn: {
          subject: 'আপনার কোরবানির পশুর তথ্য',
          body: 'আসসালামু আলাইকুম {{donor_name}},\n\n"{{project_name}}"-এ আপনার কোরবানির তথ্য:\nপশু: {{animal}}\nআপনার অংশ: {{share_text}}\nকোরবানির স্থান: {{spot}}\nদায়িত্বে আছেন: {{volunteer_name}}\n\nকোরবানির পর পশু, মাংস আর প্যাকেটের ছবি আপনাকে ইমেইলে পাঠানো হবে, ইনশাআল্লাহ। কোনো প্রশ্ন থাকলে {{contact_phone}} নম্বরে যোগাযোগ করুন।\n\nজাযাকাল্লাহু খাইরান।',
        },
        en: {
          subject: 'Details of your Qurbani animal',
          body: 'Assalamu alaikum {{donor_name}},\n\nYour Qurbani in "{{project_name}}":\nAnimal: {{animal}}\nYour part: {{share_text}}\nQurbani spot: {{spot}}\nIn charge: {{volunteer_name}}\n\nAfter the Qurbani, photos of the animal, the meat and the packet will be emailed to you, in sha Allah. For any question, call {{contact_phone}}.\n\nJazakallahu khairan.',
        },
      },
      sms: {
        bn: {
          body: 'আসসালামু আলাইকুম। "{{project_name}}": আপনার পশু {{animal}}, {{share_text}}। স্থান: {{spot}}। দায়িত্বে: {{volunteer_name}}। যোগাযোগ: {{contact_phone}}',
        },
        en: {
          body: 'Assalamu alaikum. "{{project_name}}": your animal {{animal}}, {{share_text}}. Spot: {{spot}}. In charge: {{volunteer_name}}. Contact: {{contact_phone}}',
        },
      },
    },
  },
  {
    key: 'donor_animal_photos',
    name: { bn: 'ডোনারকে কোরবানির ছবি', en: 'Qurbani photos to a donor' },
    variables: [
      'project_name',
      'donor_name',
      'animal',
      'share_text',
      'spot',
      'volunteer_name',
      'contact_phone',
    ],
    channels: {
      email: {
        bn: {
          subject: 'আপনার কোরবানির ছবি',
          body: 'আসসালামু আলাইকুম {{donor_name}},\n\nআলহামদুলিল্লাহ, "{{project_name}}"-এ আপনার কোরবানি হয়ে গেছে।\nপশু: {{animal}}\nআপনার অংশ: {{share_text}}\nকোরবানির স্থান: {{spot}}\nদায়িত্বে ছিলেন: {{volunteer_name}}\n\nপশু, মাংস আর প্যাকেটের তিনটি ছবি এই ইমেইলের সাথে দেওয়া হলো। কোনো প্রশ্ন থাকলে {{contact_phone}} নম্বরে যোগাযোগ করুন।\n\nআল্লাহ আপনার কোরবানি কবুল করুন। জাযাকাল্লাহু খাইরান।',
        },
        en: {
          subject: 'Photos of your Qurbani',
          body: 'Assalamu alaikum {{donor_name}},\n\nAlhamdulillah, your Qurbani in "{{project_name}}" is done.\nAnimal: {{animal}}\nYour part: {{share_text}}\nQurbani spot: {{spot}}\nIn charge: {{volunteer_name}}\n\nThe three photos of the animal, the meat and the packet are attached. For any question, call {{contact_phone}}.\n\nMay Allah accept your Qurbani. Jazakallahu khairan.',
        },
      },
    },
  },
  {
    key: 'donor_message_failed',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'ডোনারের কাছে বার্তা যায়নি',
        body: '"{{project_name}}" প্রকল্পের একজন ডোনারের কাছে বার্তা পাঠানো যায়নি। ডোনারের তালিকা থেকে আবার পাঠান।',
      },
      {
        title: 'A message to a donor failed',
        body: 'A message to a donor of the project "{{project_name}}" could not be sent. Send it again from the donor list.',
      },
    ),
  },
  {
    key: 'animal_allocated',
    variables: ['project_name', 'quantity'],
    channels: inApp(
      {
        title: 'কোরবানির পশু আপনাকে দেওয়া হয়েছে',
        body: '"{{project_name}}" প্রকল্পের {{quantity}}টি পশু আপনাকে দেওয়া হয়েছে।',
      },
      {
        title: 'Qurbani animals given to you',
        body: 'You have been given {{quantity}} animal(s) of the project "{{project_name}}".',
      },
    ),
  },
  {
    key: 'visit_requested',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'আবার ভিজিট করতে হবে',
        body: 'অফিস "{{project_name}}" প্রকল্পের একটি আবেদনের জায়গায় আবার ভিজিট করতে বলেছে।',
      },
      {
        title: 'Another visit asked',
        body: 'The office asked for another visit to an application of the project "{{project_name}}".',
      },
    ),
  },
  {
    key: 'package_sent',
    variables: ['project_name', 'quantity'],
    channels: inApp(
      {
        title: 'প্যাকেট পাঠানো হয়েছে',
        body: '"{{project_name}}" প্রকল্পের {{quantity}}টি প্যাকেট আপনার কুরিয়ার ঠিকানায় পাঠানো হয়েছে। হাতে পেলে রিসিভ নিশ্চিত করুন।',
      },
      {
        title: 'Packages sent',
        body: '{{quantity}} packages of the project "{{project_name}}" have been sent to your courier address. Confirm the receipt when they arrive.',
      },
    ),
  },
  {
    key: 'package_received',
    variables: ['project_name', 'quantity'],
    channels: inApp(
      {
        title: 'প্যাকেট রিসিভ হয়েছে',
        body: '"{{project_name}}" প্রকল্পে একজন স্বেচ্ছাসেবক {{quantity}}টি প্যাকেট পাওয়া নিশ্চিত করেছেন।',
      },
      {
        title: 'Packages received',
        body: 'A volunteer has confirmed receiving {{quantity}} packages on the project "{{project_name}}".',
      },
    ),
  },
  // ---- money: a volunteer's expense claims ----
  {
    key: 'expense_claim_submitted',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'খরচের দাবি এসেছে',
        body: '"{{project_name}}" প্রকল্পে একজন স্বেচ্ছাসেবক খরচের দাবি পাঠিয়েছেন। যাচাই করুন।',
      },
      {
        title: 'An expense claim arrived',
        body: 'A volunteer has sent an expense claim on the project "{{project_name}}". Please verify it.',
      },
    ),
  },
  {
    key: 'expense_claim_verified',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'খরচের দাবি যাচাই হয়েছে',
        body: '"{{project_name}}" প্রকল্পে আপনার খরচের দাবি যাচাই হয়েছে। পরিশোধের অপেক্ষায় আছে।',
      },
      {
        title: 'Expense claim verified',
        body: 'Your expense claim on the project "{{project_name}}" has been verified and waits for payment.',
      },
    ),
  },
  {
    key: 'expense_claim_returned',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'খরচের দাবি সংশোধনে ফেরত এসেছে',
        body: '"{{project_name}}" প্রকল্পে আপনার খরচের দাবি সংশোধনের জন্য ফেরত এসেছে। কারণ দেখে ঠিক করে আবার পাঠান।',
      },
      {
        title: 'Expense claim sent back',
        body: 'Your expense claim on the project "{{project_name}}" was sent back for correction. Read the reason, correct it and send it again.',
      },
    ),
  },
  {
    key: 'expense_claim_rejected',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'খরচের দাবি গৃহীত হয়নি',
        body: '"{{project_name}}" প্রকল্পে আপনার খরচের দাবি গৃহীত হয়নি। কারণ দাবিতে দেখুন।',
      },
      {
        title: 'Expense claim rejected',
        body: 'Your expense claim on the project "{{project_name}}" was rejected. The reason is on the claim.',
      },
    ),
  },
  {
    key: 'expense_claim_paid',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'খরচের টাকা পরিশোধ হয়েছে',
        body: '"{{project_name}}" প্রকল্পে আপনার খরচের দাবির টাকা পরিশোধ হয়েছে। তারিখ আর ট্রানজেকশন আইডি দাবিতে দেখুন।',
      },
      {
        title: 'Expense claim paid',
        body: 'Your expense claim on the project "{{project_name}}" has been paid. The date and the transaction id are on the claim.',
      },
    ),
  },
  {
    key: 'expense_claim_paid_office',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'খরচের দাবি পরিশোধ হয়েছে',
        body: '"{{project_name}}" প্রকল্পে একজন স্বেচ্ছাসেবকের খরচের দাবির টাকা পরিশোধ করা হয়েছে। তারিখ আর ট্রানজেকশন আইডি দাবিতে দেখুন।',
      },
      {
        title: 'Expense claim payment recorded',
        body: 'The payment of an expense claim of a volunteer on the project "{{project_name}}" has been recorded. The date and the transaction id are on the claim.',
      },
    ),
  },
  {
    key: 'distribution_report',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'মৃত্যু বা এলাকা ছাড়ার খবর',
        body: '"{{project_name}}" প্রকল্পে একজন উপকারভোগী মারা গেছেন বা এলাকা ছেড়েছেন বলে খবর এসেছে। আবেদনটি খুলে খবরটি নিশ্চিত করুন বা ফিরিয়ে দিন।',
      },
      {
        title: 'Death or relocation reported',
        body: 'A beneficiary of the project "{{project_name}}" was reported to have died or left the area. Open the application to confirm or turn down the report.',
      },
    ),
  },
  // ---- distribution: the monitoring alerts, for the Monitoring Team, the project's PM and,
  // where the alert lies in an area, that area's RPM ----
  {
    key: 'damaged_goods',
    variables: ['project_name', 'region_name'],
    channels: inApp(
      {
        title: 'মাল নষ্ট বা হারিয়েছে',
        body: '"{{project_name}}" প্রকল্পের {{region_name}} এলাকায় বিতরণের মাল নষ্ট বা হারিয়ে যাওয়ার খবর এসেছে। মালের হিসাবে কারণ আর ছবি দেখুন।',
      },
      {
        title: 'Goods damaged or lost',
        body: 'Damaged or lost goods were reported in {{region_name}} on the project "{{project_name}}". See the reason and the photos in its stock account.',
      },
    ),
  },
  {
    key: 'stock_shortage',
    variables: ['project_name', 'region_name'],
    channels: inApp(
      {
        title: 'মালের ঘাটতি',
        body: '"{{project_name}}" প্রকল্পের {{region_name}} এলাকায় মাল কম পড়েছে, তাই কিছু আবেদন আবার ওয়েটলিস্টে গেছে।',
      },
      {
        title: 'Goods ran short',
        body: 'Goods ran short in {{region_name}} on the project "{{project_name}}", so some applications went back to the waitlist.',
      },
    ),
  },
  {
    key: 'stock_unbalanced',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'মালের হিসাব মেলেনি',
        body: '"{{project_name}}" প্রকল্পের মালের হিসাব মেলেনি। PM কারণ লিখে প্রকল্পটি বন্ধ করেছেন।',
      },
      {
        title: 'Stock account does not balance',
        body: 'The stock account of the project "{{project_name}}" does not balance. The PM closed the project with a reason.',
      },
    ),
  },
  {
    key: 'distribution_without_photo',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'ছবি ছাড়া বিতরণ',
        body: '"{{project_name}}" প্রকল্প বন্ধের সময়ও কিছু বিতরণের ছবি আসেনি।',
      },
      {
        title: 'Distribution without a photo',
        body: 'Some distributions on the project "{{project_name}}" still had no photo when the project closed.',
      },
    ),
  },
  {
    key: 'return_outstanding',
    variables: ['project_name'],
    channels: inApp(
      {
        title: 'ফেরতের টাকা বাকি',
        body: '"{{project_name}}" প্রকল্প বন্ধ, কিন্তু অগ্রিমের ফেরতের টাকা এখনো সব আসেনি।',
      },
      {
        title: 'Returned money still out',
        body: 'The project "{{project_name}}" is closed, but the money its advances return has not all come back.',
      },
    ),
  },
  // ---- the alerts of the daily scan: the same readers; budget use only those of them who
  // may see the session's budget. A text names the area and the figures, never a person ----
  {
    key: 'review_waiting',
    variables: ['project_name', 'region_name', 'count', 'days'],
    channels: inApp(
      {
        title: 'রিভিউয়ের অপেক্ষায় আবেদন',
        body: '"{{project_name}}" প্রকল্পের {{region_name}} এলাকায় {{count}}টি আবেদন {{days}} দিনের বেশি রিভিউয়ের অপেক্ষায় আছে।',
      },
      {
        title: 'Applications waiting for review',
        body: 'Applications waiting more than {{days}} days for review in {{region_name}} on the project "{{project_name}}": {{count}}.',
      },
    ),
  },
  {
    key: 'approval_waiting',
    variables: ['project_name', 'region_name', 'count', 'days'],
    channels: inApp(
      {
        title: 'অনুমোদনের অপেক্ষায় আবেদন',
        body: '"{{project_name}}" প্রকল্পের {{region_name}} এলাকায় {{count}}টি আবেদন {{days}} দিনের বেশি অনুমোদনের অপেক্ষায় আছে।',
      },
      {
        title: 'Applications waiting for approval',
        body: 'Applications waiting more than {{days}} days for approval in {{region_name}} on the project "{{project_name}}": {{count}}.',
      },
    ),
  },
  {
    key: 'inactive_volunteers',
    variables: ['project_name', 'region_name', 'count', 'days'],
    channels: inApp(
      {
        title: 'নিষ্ক্রিয় স্বেচ্ছাসেবক',
        body: '"{{project_name}}" প্রকল্পের {{region_name}} এলাকায় {{count}} জন স্বেচ্ছাসেবক {{days}} দিনের বেশি কোনো কাজ করেননি।',
      },
      {
        title: 'Inactive volunteers',
        body: 'Volunteers with no work for more than {{days}} days in {{region_name}} on the project "{{project_name}}": {{count}}.',
      },
    ),
  },
  {
    key: 'photos_missing',
    variables: ['project_name', 'region_name', 'count'],
    channels: inApp(
      {
        title: 'বিতরণের ছবি আসেনি',
        body: '"{{project_name}}" প্রকল্পের {{region_name}} এলাকায় একজন স্বেচ্ছাসেবকের {{count}}টি বিতরণের ছবি এখনো আসেনি।',
      },
      {
        title: 'Distribution photos missing',
        body: 'A volunteer in {{region_name}} on the project "{{project_name}}" has distributions still without their photos: {{count}}.',
      },
    ),
  },
  {
    key: 'stock_difference',
    variables: ['project_name', 'region_name'],
    channels: inApp(
      {
        title: 'স্বেচ্ছাসেবকের মালের হিসাব মিলছে না',
        body: '"{{project_name}}" প্রকল্পের {{region_name}} এলাকায় একজন স্বেচ্ছাসেবকের মালের হিসাব মিলছে না। মালের হিসাব খুলে দেখুন।',
      },
      {
        title: 'A volunteer’s stock account does not balance',
        body: 'The stock account of a volunteer in {{region_name}} on the project "{{project_name}}" does not balance. Open the stock account to see it.',
      },
    ),
  },
  {
    key: 'identity_attempts',
    variables: ['project_name', 'region_name', 'count'],
    channels: inApp(
      {
        title: 'একই পরিচয়ে বারবার চেষ্টা',
        body: '"{{project_name}}" প্রকল্পের {{region_name}} এলাকায় একজন স্বেচ্ছাসেবক {{count}} বার এমন ব্যক্তির আবেদন করতে চেয়েছেন, যাঁর পরিচয় আগে থেকেই আছে।',
      },
      {
        title: 'Repeated attempts on a known identity',
        body: 'A volunteer in {{region_name}} on the project "{{project_name}}" tried {{count}} times to apply for a person whose identity is already known.',
      },
    ),
  },
  {
    key: 'budget_use',
    variables: ['project_name', 'percent'],
    channels: inApp(
      {
        title: 'বাজেট ব্যবহার সতর্কসীমা ছাড়িয়েছে',
        body: '"{{project_name}}" প্রকল্পের বাজেটের {{percent}}% ব্যবহার হয়ে গেছে।',
      },
      {
        title: 'Budget use is above the alert level',
        body: '{{percent}}% of the budget of the project "{{project_name}}" has been used.',
      },
    ),
  },
  // ---- exports: the requester alone hears about their own file ----
  {
    key: 'export_ready',
    variables: ['list_name'],
    channels: inApp(
      {
        title: 'এক্সপোর্ট তৈরি',
        body: '"{{list_name}}" এক্সপোর্ট তৈরি হয়েছে। "আমার এক্সপোর্ট" থেকে নামিয়ে নিন। ফাইলটি 30 দিন থাকবে।',
      },
      {
        title: 'Export ready',
        body: 'The "{{list_name}}" export is ready. Download it from "My exports". The file is kept for 30 days.',
      },
    ),
  },
  {
    key: 'export_failed',
    variables: ['list_name'],
    channels: inApp(
      {
        title: 'এক্সপোর্ট হয়নি',
        body: '"{{list_name}}" এক্সপোর্ট তৈরি করা যায়নি। "আমার এক্সপোর্ট" থেকে কারণ দেখে আবার চেষ্টা করুন।',
      },
      {
        title: 'Export failed',
        body: 'The "{{list_name}}" export could not be made. See why in "My exports" and try again.',
      },
    ),
  },
  // ---- problem reports: never the text of a report or of its resolution ----
  {
    key: 'problem_report_new',
    variables: ['count'],
    channels: inApp(
      {
        title: 'নতুন সমস্যার রিপোর্ট',
        body: '{{count}}টি নতুন সমস্যার রিপোর্ট এসেছে। তালিকা খুলে দেখে নিন।',
      },
      {
        title: 'New problem reports',
        body: 'New problem reports: {{count}}. Open the list to look into them.',
      },
    ),
  },
  {
    key: 'problem_report_resolved',
    variables: [],
    channels: inApp(
      {
        title: 'সমস্যার সমাধান হয়েছে',
        body: 'আপনার জানানো একটি সমস্যার সমাধান হয়েছে। মন্তব্য দেখতে রিপোর্টটি খুলুন।',
      },
      {
        title: 'Your problem report is resolved',
        body: 'A problem you reported has been resolved. Open the report to read the comment.',
      },
    ),
  },
];

/** Variables that name a person; an in-app text never uses them (only emails to officials may). */
export const PERSON_VARIABLES: readonly string[] = [
  'name',
  'applicant_name',
  'volunteer_name',
  'user_name',
  'from_name',
  'previous_name',
  'new_name',
  'lead_name',
];

/**
 * Sample values of every declared variable, for the template preview in both languages; numbers
 * are numbers and bilingual data is { bn, en } as at a real event.
 */
export const TEMPLATE_SAMPLES: Record<string, string | number | { bn: string; en: string }> = {
  code: '123456',
  minutes: 5,
  donor_name: 'নমুনা ডোনার',
  animal: { bn: 'গরু 3', en: 'Cow 3' },
  share_text: { bn: '7 ভাগের 2 ভাগ', en: '2 of 7 shares' },
  spot: {
    bn: 'নমুনা ইউনিয়ন, নমুনা উপজেলা, নমুনা জেলা',
    en: 'Sample union, Sample upazila, Sample district',
  },
  volunteer_name: 'নমুনা স্বেচ্ছাসেবক',
  contact_phone: '01700000000',
  hours: 72,
  name: 'নমুনা নাম',
  job_id: 'CSS-123',
  link: 'https://erp.example.org/invite#token',
  region_name: { bn: 'ঢাকা বিভাগ', en: 'Dhaka division' },
  applicant_name: 'নমুনা আবেদনকারী',
  field_name: { bn: 'মোবাইল নম্বর', en: 'Mobile number' },
  designation: 'আঞ্চলিক ব্যবস্থাপক',
  note: 'সঠিক নম্বর দিন',
  reason: 'নমুনা কারণ',
  summary: { bn: 'অনুমোদনের অনুমতি যোগ হয়েছে', en: 'the approval permission was added' },
  device_name: 'Pixel 7',
  count: 3,
  days: 7,
  percent: 92,
  quantity: 50,
  date: '17-10-2026',
  user_name: 'নমুনা ব্যবহারকারী',
  from_name: 'নমুনা অফিসিয়াল',
  previous_name: 'নমুনা আগের জন',
  new_name: 'নমুনা নতুন জন',
  project_name: { bn: 'শীতবস্ত্র 2026', en: 'Winter Clothing 2026' },
  message: 'এবার সম্ভব হলো না',
  app_no: 'WC-2026-00012',
  role_name: { bn: 'রিজিওনাল প্রোগ্রাম ম্যানেজার', en: 'Regional Program Manager' },
  result: { bn: 'সম্মতি দিয়েছেন', en: 'accepted' },
  new_date: '31-12-2026',
  work_title: 'সেলাই মেশিনে ঘুরে দাঁড়ানো',
  list_name: { bn: 'উপকারভোগীর তালিকা', en: 'Beneficiary list' },
  problem: {
    bn: 'শেষ সফল ব্যাকআপ হয়েছে 30 ঘণ্টা আগে।',
    en: 'The last successful backup was 30 hours ago.',
  },
};

/** A {{name}} placeholder; the renderer and the editor's check read the same pattern. */
export const PLACEHOLDER = /\{\{\s*(\w+)\s*\}\}/g;

/** Placeholders used in a text, e.g. "{{code}}" → "code". */
export function templateVariables(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((m) => m[1] as string);
}

/**
 * The name of a notification for the admin screens, in both languages: its own name, else its
 * in-app title, else its email subject as shipped, a value in it shown as "…". Null for a key the
 * catalogue does not know, which the screen shows as it is.
 */
export function templateName(key: string): Record<Locale, string> | null {
  const t = NOTIFICATION_TEMPLATES.find((x) => x.key === key);
  if (!t) return null;
  const pick = (l: Locale) =>
    // eslint-disable-next-line security/detect-object-injection -- l is one of the two languages
    (t.name?.[l] ?? t.channels.in_app?.[l].title ?? t.channels.email?.[l].subject ?? key).replace(
      PLACEHOLDER,
      '…',
    );
  return { bn: pick('bn'), en: pick('en') };
}

/**
 * The values an in-app row may keep: what happened, the place, the project, counts, the reader's
 * own text and the record ids of the link. Anything else, a person's name above all, is left out.
 */
export const IN_APP_PARAMS: readonly string[] = [
  'count',
  // the figures of a monitoring alert
  'days',
  'percent',
  // the number of packages of a dispatch
  'quantity',
  'minutes',
  'date',
  'new_date',
  'region_name',
  'field_name',
  // the application's number, never the person's name
  'app_no',
  // the reader's own new role
  'role_name',
  // the reader's own new designation
  'designation',
  'project_name',
  'result',
  'reason',
  'note',
  'summary',
  'device_name',
  'message',
  'userId',
  'projectId',
  'applicationId',
  'work_title',
  'referralId',
  // the volunteer's expense claim a notice links to
  'claimId',
  // the issue of a project a notice links to
  'issueId',
  'list_name',
  'jobId',
  // the server problem the operations check found, in both languages; it names no person
  'problem',
];

export function inAppParams<T>(params: Record<string, T>): Record<string, T> {
  return Object.fromEntries(
    Object.entries(params).filter(([name]) => IN_APP_PARAMS.includes(name)),
  );
}

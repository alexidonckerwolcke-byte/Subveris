import { config } from 'dotenv';
import fs from 'fs';
import path from 'path';

// Load environment variables FIRST
const envPathLocal = path.resolve(process.cwd(), '.env.local');
const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPathLocal)) {
  config({ path: envPathLocal });
} else {
  config({ path: envPath });
}

import { createClient } from '@supabase/supabase-js';
import { emailService } from '../server/email.js';
import { shouldSendWeeklyDigest } from '../supabase/functions/api/notification-preferences.ts';

// Fix env names: allow Vite-style settings to provide Supabase runtime config
if (!process.env.SUPABASE_URL && process.env.VITE_SUPABASE_URL) {
  process.env.SUPABASE_URL = process.env.VITE_SUPABASE_URL;
}

if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
  process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.VITE_SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY;
}

if (!process.env.SUPABASE_ANON_KEY && process.env.VITE_SUPABASE_ANON_KEY) {
  process.env.SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;
}

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_SERVICE_ROLE_KEY || process.env.SERVICE_ROLE_KEY;
const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
const initialKey = serviceKey || anonKey;
const testUserEmail = process.env.TEST_USER_EMAIL?.trim();
const testRun = process.env.TEST_RUN === 'true';

// This job runs in public GitHub Actions logs: never log an email address, a
// user id or a raw error (it can contain personal data). Counts and a short
// reason only.
function reason(err: unknown): string {
  const text = err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String((err as any).message) : String(err ?? 'unknown');
  return text.replace(/[^\s@]+@[^\s@]+/g, '[email]').replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '[id]').slice(0, 120);
}
let usingServiceKey = Boolean(serviceKey);

console.log('[Weekly Digest] Supabase URL loaded:', supabaseUrl ? 'YES' : 'NO');
console.log('[Weekly Digest] Using service key:', usingServiceKey);
console.log('[Weekly Digest] Has anon key:', !!anonKey);

if (!supabaseUrl) {
  throw new Error('Missing Supabase URL. Set SUPABASE_URL or VITE_SUPABASE_URL in the environment or GitHub secrets.');
}

if (!initialKey) {
  throw new Error('Missing Supabase key. Set SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY in the environment or GitHub secrets.');
}

let supabase = createClient(supabaseUrl, initialKey);

async function maybeRetryWithAnon<T>(result: { data: T; error: any }, operation: () => Promise<{ data: T; error: any }>) {
  if (result.error?.message?.includes('Invalid API key') && anonKey && usingServiceKey) {
    console.warn('[Weekly Digest] Service key invalid; retrying with anon key.');
    supabase = createClient(supabaseUrl, anonKey);
    usingServiceKey = false;
    return operation();
  }
  return result;
}

async function getUserEmail(userId: string): Promise<string | null> {
  if (usingServiceKey) {
    const { data: userData, error: userError } = await supabase.auth.admin.getUserById(userId);
    if (!userError && userData?.user?.email) {
      return userData.user.email;
    }
  }

  const { data, error } = await supabase
    .from('users')
    .select('email')
    .eq('id', userId)
    .single();

  if (!error && data?.email) {
    return data.email;
  }

  console.warn('[Weekly Digest] Could not load an email address for one user:', reason(error ?? 'not found'));
  return null;
}

// Helper to get user's preferred currency
async function getUserCurrency(userId: string): Promise<string> {
  try {
    const { data } = await supabase
      .from('users')
      .select('currency')
      .eq('id', userId)
      .single();
    return data?.currency || 'USD';
  } catch (err) {
    console.warn('[Weekly Digest] Could not read the currency for one user; using USD:', reason(err));
    return 'USD';
  }
}

/** The Supabase Auth account with this email address (case-insensitive). */
async function findAuthUserIdByEmail(email: string): Promise<{ id: string | null; error: unknown }> {
  if (!usingServiceKey) return { id: null, error: 'The service role key is needed to look up the test account.' };
  const wanted = email.trim().toLowerCase();
  const perPage = 1000;
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) return { id: null, error };
    const users = data?.users ?? [];
    const match = users.find((user) => user.email?.toLowerCase() === wanted);
    if (match) return { id: match.id, error: null };
    if (users.length < perPage) break;
  }
  return { id: null, error: null };
}

async function sendSingleTestDigest() {
  if (!testUserEmail || testUserEmail.length === 0) {
    console.error('[Weekly Digest] TEST_USER_EMAIL is not set; nothing was sent.');
    process.exitCode = 1;
    return;
  }

  // Email addresses live in Supabase Auth, not in public.users (that table
  // only keeps the id and currency), so the account is looked up there.
  const { id: testUserId, error: testUserError } = await findAuthUserIdByEmail(testUserEmail);
  const testUser = testUserId ? { id: testUserId } : null;
  if (testUserError || !testUser?.id) {
    console.error('[Weekly Digest] No Subveris account uses the test address; nothing was sent.', testUserError ? reason(testUserError) : '');
    process.exitCode = 1;
    return;
  }

  console.log('[Weekly Digest] TEST_RUN enabled. Sending one test digest to the test address.');

  const digestData = {
    totalSubscriptions: 0,
    monthlySpending: 0,
    weeklySavings: 0,
    currency: 'USD',
    topSubscriptions: [],
  };

  const result = await emailService.sendWeeklyDigest(testUser.id, testUserEmail, digestData);

  if (result.success) {
    console.log('[Weekly Digest] Sent the test digest.');
    return;
  }

  console.error('[Weekly Digest] The test digest was not sent:', reason(result.error));
  process.exitCode = 1;
}

async function sendWeeklyDigests() {
  console.log('[Weekly Digest] Starting weekly digest email job');

  if (testUserEmail) {
    await sendSingleTestDigest();
    return;
  }

  try {
    let prefRowResult = await supabase
      .from('notification_preferences')
      .select('user_id,email_notifications,weekly_digest');

    prefRowResult = await maybeRetryWithAnon(prefRowResult, async () =>
      supabase.from('notification_preferences').select('user_id,email_notifications,weekly_digest')
    );

    const { data: preferenceRows, error: preferenceRowsError } = prefRowResult;

    if (preferenceRowsError) {
      console.error('[Weekly Digest] Error fetching preference rows:', reason(preferenceRowsError));
      process.exitCode = 1;
      return;
    }

    const preferencesByUserId = new Map(
      preferenceRows?.map((preference) => [preference.user_id, preference]) || [],
    );
    const existingPrefUserIds = new Set<string>(preferencesByUserId.keys());
    const enabledUserIds = new Set(
      (preferenceRows ?? [])
        .filter((preference) => shouldSendWeeklyDigest(preference))
        .map((preference) => preference.user_id),
    );

    // Include users who have no notification preference row yet, because defaults are enabled
    let userResult = await supabase
      .from('users')
      .select('id');

    userResult = await maybeRetryWithAnon(userResult, async () =>
      supabase.from('users').select('id')
    );

    const { data: allUsers, error: userError } = userResult;

    if (userError || !allUsers) {
      console.error('[Weekly Digest] Error fetching users:', reason(userError));
      process.exitCode = 1;
      return;
    }

    const defaultEnabledUserIds = allUsers
      .map((user) => user.id)
      .filter((userId) => !existingPrefUserIds.has(userId));

    if (defaultEnabledUserIds.length > 0) {
      const { error: backfillError } = await supabase
        .from('notification_preferences')
        .insert(
          defaultEnabledUserIds.map((userId) => ({
            user_id: userId,
            email_notifications: true,
            push_notifications: true,
            weekly_digest: true,
          }))
        );

      if (backfillError) {
        console.warn('[Weekly Digest] Failed to backfill default preference rows:', reason(backfillError));
      } else {
        console.log(`[Weekly Digest] Backfilled ${defaultEnabledUserIds.length} default preference rows`);
      }
    }

    const allEnabledUserIds = Array.from(enabledUserIds)
      .concat(defaultEnabledUserIds)
      .filter((userId, index, userIds) => userIds.indexOf(userId) === index);

    if (allEnabledUserIds.length === 0) {
      console.log('[Weekly Digest] No users have weekly digest enabled');
      return;
    }

    console.log(`[Weekly Digest] Found ${allEnabledUserIds.length} users with weekly digest enabled or default enabled`);

    let successCount = 0;
    let errorCount = 0;
    let skippedCount = 0;

    for (const userId of allEnabledUserIds) {
      try {

        // Get user email from auth
        const { data: userData, error: userError } = await supabase.auth.admin.getUserById(userId);

        if (userError || !userData?.user?.email) {
          console.warn('[Weekly Digest] Could not get the email address of one user:', reason(userError ?? 'no email'));
          errorCount++;
          continue;
        }

        const userEmail = userData.user.email;

        // Get user's subscriptions for the digest
        const { data: subscriptions, error: subError } = await supabase
          .from('subscriptions')
          .select('*')
          .eq('user_id', userId)
          .neq('status', 'deleted');

        if (subError) {
          console.error('[Weekly Digest] Error fetching subscriptions for one user:', reason(subError));
          errorCount++;
          continue;
        }

        if (!subscriptions || subscriptions.length === 0) {
          skippedCount++;
          continue;
        }

        // Calculate metrics
        const activeSubscriptions = subscriptions.filter(s => s.status === 'active' || s.status === 'unused').length;
        const totalMonthlySpend = subscriptions
          .filter(s => s.status !== 'deleted' && s.status !== 'to-cancel')
          .reduce((total, sub) => {
            const amount = sub.amount;
            switch (sub.frequency) {
              case 'yearly': return total + amount / 12;
              case 'quarterly': return total + amount / 3;
              case 'weekly': return total + amount * 4.33; // ~4.33 weeks per month
              default: return total + amount;
            }
          }, 0);

        // Get top subscriptions by monthly cost
        const topSubscriptions = subscriptions
          .filter(s => s.status !== 'deleted' && s.status !== 'to-cancel')
          .map(sub => {
            const monthlyAmount = sub.frequency === 'yearly' ? sub.amount / 12 :
                                sub.frequency === 'quarterly' ? sub.amount / 3 :
                                sub.frequency === 'weekly' ? sub.amount * 4.33 : sub.amount;
            return {
              name: sub.name,
              amount: monthlyAmount,
            };
          })
          .sort((a, b) => b.amount - a.amount)
          .slice(0, 5);

        // Get user currency
        const userCurrency = await getUserCurrency(userId);

        // Prepare digest data
        const digestData = {
          totalSubscriptions: subscriptions.length,
          monthlySpending: totalMonthlySpend,
          weeklySavings: 0,
          currency: userCurrency,
          topSubscriptions
        };

        // Send the digest
        const result = await emailService.sendWeeklyDigest(userId, userEmail, digestData);

        if (result.success) {
          successCount++;
        } else {
          console.error('[Weekly Digest] One digest was not sent:', reason(result.error));
          errorCount++;
        }

      } catch (err) {
        console.error('[Weekly Digest] Error processing one user:', reason(err));
        errorCount++;
      }
    }

    console.log(`[Weekly Digest] Job completed. Sent: ${successCount}, no subscriptions: ${skippedCount}, errors: ${errorCount}`);
    // A run where digests failed shows as failed on GitHub, so it is noticed.
    if (errorCount > 0) process.exitCode = 1;

  } catch (err) {
    console.error('[Weekly Digest] Fatal error in weekly digest job:', reason(err));
    process.exitCode = 1;
  }
}

// Run the job
sendWeeklyDigests().catch((err) => {
  console.error('[Weekly Digest] The job stopped:', reason(err));
  process.exitCode = 1;
});
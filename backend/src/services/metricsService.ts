import { createClient, SupabaseClient } from '@supabase/supabase-js';

export interface AppMetrics {
  totalDownloads: number;
  today: number;
  yesterday: number;
  thisWeek: number;
  thisMonth: number;
}

let supabase: SupabaseClient | null = null;

function getSupabaseClient(): SupabaseClient {
  if (supabase) {
    return supabase;
  }

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error(
      'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured.'
    );
  }

  supabase = createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  return supabase;
}

export async function recordDownload(): Promise<void> {
  const client = getSupabaseClient();

  const { error } = await client
    .from('downloads')
    .insert({ file_type: 'PDF' })
    .abortSignal(AbortSignal.timeout(1500));

  if (error) {
    throw new Error(`Failed to record download: ${error.message}`);
  }
}

export async function getMetrics(): Promise<AppMetrics> {
  const client = getSupabaseClient();

  // Ghana uses UTC+0, so UTC boundaries correctly represent
  // the Ghana calendar day.
  const now = new Date();

  // Start of today: 00:00
  const startOfToday = new Date(now);
  startOfToday.setUTCHours(0, 0, 0, 0);

  // Start of yesterday
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setUTCDate(startOfYesterday.getUTCDate() - 1);

  // Start of tomorrow
  const startOfTomorrow = new Date(startOfToday);
  startOfTomorrow.setUTCDate(startOfTomorrow.getUTCDate() + 1);

  // Start of this week (Monday)
  const startOfWeek = new Date(startOfToday);
  const dayOfWeek = startOfWeek.getUTCDay();

  // JavaScript: Sunday = 0, Monday = 1, ..., Saturday = 6
  const daysSinceMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;

  startOfWeek.setUTCDate(
    startOfWeek.getUTCDate() - daysSinceMonday
  );

  // Start of this month
  const startOfMonth = new Date(
    Date.UTC(
      startOfToday.getUTCFullYear(),
      startOfToday.getUTCMonth(),
      1
    )
  );

  const [
    totalResult,
    todayResult,
    yesterdayResult,
    weekResult,
    monthResult,
  ] = await Promise.all([
    // Total downloads
    client
      .from('downloads')
      .select('*', { count: 'exact', head: true }),

    // Today
    client
      .from('downloads')
      .select('*', { count: 'exact', head: true })
      .gte('created_at', startOfToday.toISOString())
      .lt('created_at', startOfTomorrow.toISOString()),

    // Yesterday
    client
      .from('downloads')
      .select('*', { count: 'exact', head: true })
      .gte('created_at', startOfYesterday.toISOString())
      .lt('created_at', startOfToday.toISOString()),

    // This week
    client
      .from('downloads')
      .select('*', { count: 'exact', head: true })
      .gte('created_at', startOfWeek.toISOString())
      .lt('created_at', startOfTomorrow.toISOString()),

    // This month
    client
      .from('downloads')
      .select('*', { count: 'exact', head: true })
      .gte('created_at', startOfMonth.toISOString())
      .lt('created_at', startOfTomorrow.toISOString()),
  ]);

  const results = [
    totalResult,
    todayResult,
    yesterdayResult,
    weekResult,
    monthResult,
  ];

  const failedResult = results.find((result) => result.error);

  if (failedResult?.error) {
    throw new Error(
      `Failed to get download metrics: ${failedResult.error.message}`
    );
  }

  return {
    totalDownloads: totalResult.count ?? 0,
    today: todayResult.count ?? 0,
    yesterday: yesterdayResult.count ?? 0,
    thisWeek: weekResult.count ?? 0,
    thisMonth: monthResult.count ?? 0,
  };
}
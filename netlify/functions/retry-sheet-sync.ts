import { isPublishedProduction, runSheetSync } from './api.ts';

export default async function retrySheetSync(
  _request: Request,
  context: Parameters<typeof isPublishedProduction>[0]
): Promise<void> {
  if (isPublishedProduction(context)) await runSheetSync();
}

export const config = { schedule: '* * * * *' };

import type {Account} from "./auth";

export const tiers = ["guest", "free", "premium"] as const;
export type Tier = typeof tiers[number];

// The pricing preview and account features share this table. Live sync is
// listed on the roadmap only. It has no running service yet.
export const planFeatures = {
  guest:   {automaticBackup:false, plannedLiveSync:false},
  free:    {automaticBackup:true,  plannedLiveSync:false},
  premium: {automaticBackup:true,  plannedLiveSync:true},
} as const satisfies Record<Tier, {automaticBackup:boolean; plannedLiveSync:boolean}>;

// Supply the UID of the active, verified Play entitlement here when billing
// launches. A selected preview tab or a previous account cannot grant access.
export function tierFor(user:Account|null, verifiedPremiumUid?:string|null):Tier {
  if (!user?.uid || user.anonymous) return "guest";
  return user.uid===verifiedPremiumUid ? "premium" : "free";
}

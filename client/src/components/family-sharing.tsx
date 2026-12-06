import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Users,
  Plus,
  Trash2,
  Copy,
  CheckCircle2,
  AlertCircle,
  Eye,
  Wallet,
  Crown,
  UserRound,
} from "lucide-react";
import { CostPerUse } from "@/components/cost-per-use";
import { computeCostPerUseFromSubs } from "@/lib/cost-analysis";
import { computeFamilyMetrics, FamilyMetrics } from "@/lib/family-metrics";
import { filterAvailableToShare } from "@/lib/family-sharing-utils";
import { isSubscriptionDeleted } from "@/lib/utils";
import type { FamilyGroup, FamilyGroupMember, Subscription } from "@shared/schema";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useCurrency, type Currency } from "@/lib/currency-context";
import { useAuth } from "@/lib/auth-context";
import { useFamilyDataMode } from "@/hooks/use-family-data";

export function FamilyInvitations() {
  const { toast } = useToast();
  const { data: invitations = [], isLoading } = useQuery<any[]>({
    queryKey: ["/api/family-invitations"],
  });
  const respondMutation = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "accept" | "decline" }) => {
      const response = await apiRequest("POST", `/api/family-invitations/${id}/${action}`);
      return response.json();
    },
    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({ queryKey: ["/api/family-invitations"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/family-groups"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/family-groups/me/membership"] });
      toast({ title: variables.action === "accept" ? "Invitation accepted" : "Invitation declined" });
    },
    onError: (error: any) => toast({ title: "Invitation error", description: error?.message || "Could not respond to the invitation.", variant: "destructive" }),
  });

  if (isLoading || invitations.length === 0) return null;

  return (
    <Card className="border-amber-200 bg-amber-50/60">
      <CardHeader>
        <CardTitle className="text-base">Family invitations</CardTitle>
        <CardDescription>Accept an invitation before joining a family group.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {invitations.map((invitation: any) => (
          <div key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 rounded border bg-background p-3">
            <div>
              <p className="text-sm font-medium">{invitation.groupName}</p>
              <p className="text-xs text-muted-foreground">Invitation for {invitation.inviteeEmail}</p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => respondMutation.mutate({ id: invitation.id, action: "accept" })} disabled={respondMutation.isPending}>Accept</Button>
              <Button size="sm" variant="outline" onClick={() => respondMutation.mutate({ id: invitation.id, action: "decline" })} disabled={respondMutation.isPending}>Decline</Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function FamilySharing() {
  const { toast } = useToast();
  const { formatAmount } = useCurrency();
  const { user, isPremium, planType } = useAuth();
  const [newGroupName, setNewGroupName] = useState("");
  const [newMemberEmail, setNewMemberEmail] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [groupToDelete, setGroupToDelete] = useState<FamilyGroup | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [showCreateGroupLimitError, setShowCreateGroupLimitError] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [subscriptionToShare, setSubscriptionToShare] = useState<Subscription | null>(null);
  const [selectedMemberForSharing, setSelectedMemberForSharing] = useState<string>("");
  const [selectedMembersToShareWith, setSelectedMembersToShareWith] = useState<string[]>([]);
  const [optimisticSharedIds, setOptimisticSharedIds] = useState<Set<string>>(new Set());
  const [splitDialogShared, setSplitDialogShared] = useState<any | null>(null);
  const [splitValues, setSplitValues] = useState<Record<string, string>>({});

  // Fetch family groups
  const { data: groups = [], isLoading: groupsLoading } = useQuery<FamilyGroup[]>({
    queryKey: ["/api/family-groups"],
  });

  const { data: familyInvitations = [] } = useQuery<any[]>({
    queryKey: ["/api/family-invitations"],
  });

  const respondToInvitationMutation = useMutation({
    mutationFn: async ({ invitationId, action }: { invitationId: string; action: "accept" | "decline" }) => {
      const response = await apiRequest("POST", `/api/family-invitations/${invitationId}/${action}`);
      return response.json();
    },
    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({ queryKey: ["/api/family-invitations"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/family-groups"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/family-groups/me/membership"] });
      toast({
        title: variables.action === "accept" ? "Invitation accepted" : "Invitation declined",
        description: variables.action === "accept" ? "You are now a member of the family group." : "The family invitation was declined.",
      });
    },
    onError: (error: any) => toast({ title: "Invitation error", description: error?.message || "Could not respond to the invitation.", variant: "destructive" }),
  });

  // Fetch family members for selected group
  const { data: members = [], isLoading: membersLoading } = useQuery<FamilyGroupMember[]>({
    queryKey: ["/api/family-groups", selectedGroupId, "members"],
    enabled: !!selectedGroupId,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

  const getMemberDisplayName = (member: any, includeYou = true) => {
    const memberId = member?.userId ?? member?.user_id;
    const email = member?.email ?? member?.user_email;
    if (includeYou && memberId && user?.id && memberId === user.id) {
      return email ? `You (${email})` : 'You';
    }
    if (email) return email;
    return 'Family member';
  };

  // determine whether current user owns the selected group
  const isOwner = !!selectedGroupId &&
    groups.some((g) => g.id === selectedGroupId && g.ownerId === user?.id);


  // Fetch all subscriptions (from family data for owners, personal for members)

  // helper for computing which subscriptions are eligible for sharing
  // (implementation moved to a shared utility module)

  // Fetch selected member's full data
  const { data: memberData } = useQuery<any>({
    queryKey: ["/api/family-groups", selectedGroupId, "members", selectedMemberId, "dashboard"],
    enabled: !!selectedGroupId && !!selectedMemberId,
  });

  const { familyGroupId: ownerGroupId, showFamilyData: isFamilyAccessEnabled } = useFamilyDataMode();

  // Fetch family group settings
  const { data: familySettings, isLoading: settingsLoading, error: settingsError, refetch: refetchSettings } = useQuery<any>({
    queryKey: ["/api/family-groups", selectedGroupId, "settings"],
    enabled: !!selectedGroupId,
    retry: 3,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });

  // Determine effective family-data visibility by combining server setting
  // with the client's subscription eligibility (so downgrades immediately hide data).
  const effectiveShowFamilyData = Boolean(isFamilyAccessEnabled && familySettings?.show_family_data && selectedGroupId);
  const hasPaidFamilyAccess = isPremium || planType === 'premium' || planType === 'family';

  // Fetch aggregated family data
  const { data: familyData } = useQuery<any>({
    queryKey: ["/api/family-groups", selectedGroupId, "family-data"],
    enabled: effectiveShowFamilyData,
    refetchInterval: false,
  });

  // Fetch personal subscriptions (always available)
  const { data: personalSubscriptions = [] } = useQuery<Subscription[]>({
    queryKey: ["/api/subscriptions"],
    select: (data: any) => data || [],
  });

  // `allSubscriptions` will be the family-wide subscriptions when the
  // owner has enabled family data and the server returns a `subscriptions`
  // array; otherwise fall back to personal subscriptions.
  const allSubscriptions: Subscription[] = isOwner && effectiveShowFamilyData
    ? (familyData?.subscriptions ?? personalSubscriptions).filter((sub: any) => !sub?.isDetected && !sub?.is_detected)
    : personalSubscriptions;

  // Fetch shared subscriptions separately so owners can unshare even when
  // family data view is disabled.
  const { data: sharedSubscriptions = [], isLoading: sharedSubscriptionsLoading } = useQuery<any[]>({
    queryKey: ["/api/family-groups", selectedGroupId, "shared-subscriptions"],
    enabled: !!selectedGroupId,
    queryFn: async () => {
      const res = await apiRequest('GET', `/api/family-groups/${selectedGroupId}/shared-subscriptions`);
      return res.json();
    },
  });

  const sharedSubscriptionsWithDetails = (sharedSubscriptions || []).map((shared) => ({
    ...shared,
    subscription: shared.subscription || allSubscriptions.find((sub) => sub.id === shared.subscription_id) || null,
  }));

  // Also include any shared subscriptions returned inside the `familyData`
  // payload (some endpoints return them together). Merge both sources.
  const sharedFromFamilyData = (effectiveShowFamilyData ? (familyData?.sharedSubscriptions || []) : []).map((shared: any) => ({
    ...shared,
    subscription: shared.subscription || allSubscriptions.find((sub) => sub.id === shared.subscription_id) || null,
  }));

  // Combine all shared subscriptions from both API sources (deduplicate by id)
  const seenIds = new Set<string>();
  const allSharedSubscriptions = [
    ...(sharedSubscriptionsWithDetails || []),
    ...(sharedFromFamilyData || []),
  ].filter((shared) => {
    const key = shared.id || `${shared.subscription_id}`;
    if (seenIds.has(key)) return false;
    seenIds.add(key);
    return true;
  });

  const { data: costSplitResponses = [] } = useQuery<any[]>({
    queryKey: ["/api/family-groups", selectedGroupId, "cost-splits", allSharedSubscriptions.map((s: any) => s.id).join(',')],
    enabled: !!selectedGroupId && allSharedSubscriptions.length > 0,
    queryFn: async () => {
      const rows = await Promise.all(allSharedSubscriptions.map(async (shared: any) => {
        const response = await apiRequest('GET', `/api/family-groups/${selectedGroupId}/shared-subscriptions/${shared.id}/cost-splits`);
        const payload = await response.json();
        return {
          sharedSubscriptionId: shared.id,
          splits: (payload?.splits || []).map((split: any) => ({ ...split, sharedSubscriptionId: shared.id })),
          members: payload?.members || [],
        };
      }));
      return rows;
    },
  });
  const costSplits = costSplitResponses.flatMap((response: any) => response.splits || []);
  const costSplitMembers = costSplitResponses.flatMap((response: any) => response.members || []);

  // debug: log combined shared ids when running tests
  // eslint-disable-next-line no-console
  console.log('[FamilySharing] allSharedSubscriptions:', allSharedSubscriptions.map(s => ({ id: s.id, subscription_id: s.subscription_id, subName: s.subscription?.name })));

  const sharedSubscriptionIds = new Set(
    allSharedSubscriptions.map((shared) => shared.subscription_id || shared.subscription?.id).filter(Boolean)
  );

  const filteredFamilyDataSubscriptions = effectiveShowFamilyData
    ? (familyData?.subscriptions || []).filter((sub: any) =>
        !isSubscriptionDeleted(sub) &&
        !sub?.isDetected &&
        !sub?.is_detected &&
        !sharedSubscriptionIds.has(sub.id)
      )
    : [];

  // compute list of subscriptions that can be shared (excludes already-shared)
  // Use the shared utility to centralize logic and avoid duplicate filtering bugs.
  // merge any sharedSubscriptions that came directly in the familyData payload
  const mergedSharedSources = [
    ...(allSharedSubscriptions || []),
    ...(effectiveShowFamilyData ? (familyData?.sharedSubscriptions || []) : []),
  ];
  const sharedIdsFromFamilyData = new Set((effectiveShowFamilyData ? (familyData?.sharedSubscriptions || []) : []).map((s: any) => s.subscription_id || s.subscription?.id).filter(Boolean));

  // Exclude subscriptions already present in the family-data shared list from
  // the visible pool so they do not appear in the "available to share" list
  // after a server-side update (or a re-render that clears optimistic state).
  const visibleAllSubscriptions = (allSubscriptions || []).filter((sub: any) => {
    const sid = sub?.id || sub?.subscription_id;
    return !sharedIdsFromFamilyData.has(sid);
  });

  const availableToShareFinal = isOwner
    ? filterAvailableToShare(visibleAllSubscriptions, mergedSharedSources)
    : filterAvailableToShare((visibleAllSubscriptions || []).filter((sub: any) => sub.userId === user?.id), mergedSharedSources);
  // Ensure we also exclude any ids directly present in the familyData payload
  const availableToShareFinalFiltered = (availableToShareFinal || []).filter((s: any) => {
    const sid = s.id || s.subscription_id || (s.subscription && (s.subscription.id || s.subscription.subscription_id));
    return !sharedIdsFromFamilyData.has(sid) && !optimisticSharedIds.has(sid);
  });
  // debug: show which subscriptions are considered available to share
  // eslint-disable-next-line no-console
  console.log('[FamilySharing] availableToShareFinal:', (availableToShareFinalFiltered || []).map((s:any)=>s.id));
  const sharedIdsSet = new Set(allSharedSubscriptions.map((s) => s.subscription_id || s.subscription?.id).filter(Boolean));
  // eslint-disable-next-line no-console
  console.log('[FamilySharing] allSubscriptions:', (allSubscriptions || []).map((s:any)=>s.id));
  // eslint-disable-next-line no-console
  console.log('[FamilySharing] sharedIdsSet:', Array.from(sharedIdsSet));

  // Compute simple metrics client-side as a fallback when server doesn't provide precomputed metrics
  const familyMetrics: FamilyMetrics = computeFamilyMetrics(familyData, familyData?.timeZone);
  // whichever metrics object we display (server may eventually add metrics to the
  // family-data payload, so prefer that with a fallback to our computed values)
  const displayMetrics = familyData?.metrics ?? familyMetrics;

  // Create group mutation
  const createGroupMutation = useMutation({
    mutationFn: async (name: string) => {
      const response = await apiRequest("POST", "/api/family-groups", { name });
      return response.json();
    },
    onSuccess: (createdGroup: FamilyGroup) => {
      // First, update the cache with the new group
      queryClient.setQueryData<FamilyGroup[]>(["/api/family-groups"], (currentGroups = []) => {
        if (!createdGroup || !createdGroup.id) return currentGroups;
        const exists = currentGroups.some((group) => group.id === createdGroup.id);
        if (exists) return currentGroups;
        return [...currentGroups, createdGroup];
      });
      setSelectedGroupId(createdGroup.id);
      setNewGroupName("");
      toast({
        title: "Family group created",
        description: "Your family group has been created successfully.",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to create family group",
        variant: "destructive",
      });
    },
  });

  // Delete group mutation
  const deleteGroupMutation = useMutation({
    mutationFn: async (groupId: string) => {
      await apiRequest("DELETE", `/api/family-groups/${groupId}`);
    },
    onSuccess: async () => {
      // Invalidate and force refetch of family groups and membership info
      await queryClient.invalidateQueries({ queryKey: ["/api/family-groups"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/family-groups/me/membership"] });
      await queryClient.refetchQueries({ queryKey: ["/api/family-groups"], exact: true });
      await queryClient.refetchQueries({ queryKey: ["/api/family-groups/me/membership"], exact: true });
      setSelectedGroupId(null);
      toast({
        title: "Family group deleted",
        description: "The family group has been removed.",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to delete family group",
        variant: "destructive",
      });
    },
  });

  // Add member mutation
  const addMemberMutation = useMutation({
    mutationFn: async (memberIdentifier: string) => {
      if (!selectedGroupId) {
        throw new Error("No family group selected");
      }
      const response = await apiRequest("POST", `/api/family-groups/${selectedGroupId}/members`, {
        memberIdentifier,
      });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/family-groups", selectedGroupId, "members"] });
      setNewMemberEmail("");
      toast({
        title: "Invitation sent",
        description: "The user must accept the invitation before joining the family group.",
      });
    },
    onError: (error: any) => {
      const errorMsg = error?.message || "Failed to add family member";
      toast({
        title: "Error",
        description: errorMsg,
        variant: "destructive",
      });
    },
  });

  // Remove member mutation
  const removeMemberMutation = useMutation({
    mutationFn: async (memberId: string) => {
      await apiRequest("DELETE", `/api/family-groups/${selectedGroupId}/members/${memberId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/family-groups", selectedGroupId, "members"] });
      queryClient.invalidateQueries({ queryKey: ["/api/family-groups", selectedGroupId, "family-data"] });
      queryClient.invalidateQueries({ queryKey: ["/api/metrics"] });
      queryClient.invalidateQueries({ queryKey: ["/api/spending/monthly"] });
      queryClient.invalidateQueries({ queryKey: ["/api/spending/category"] });
      queryClient.invalidateQueries({ queryKey: ["/api/calendar-events"] });
      toast({
        title: "Member removed",
        description: "Family member has been removed.",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to remove family member",
        variant: "destructive",
      });
    },
  });


  // Share subscription mutation (owner only)
  const shareSubscriptionMutation = useMutation({
    mutationFn: async ({ subscriptionId, memberIds }: { subscriptionId: string; memberIds: string[] }) => {
      if (!selectedGroupId) throw new Error('No group selected');
      const res = await apiRequest('POST', `/api/family-groups/${selectedGroupId}/share-subscription`, {
        subscriptionId,
        memberIds
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/family-groups", selectedGroupId, "family-data"] });
      queryClient.invalidateQueries({ queryKey: ["/api/family-groups", selectedGroupId, "shared-subscriptions"] });
      setShareDialogOpen(false);
      setSubscriptionToShare(null);
      setSelectedMembersToShareWith([]);
      toast({ title: 'Shared', description: 'Subscription has been shared with selected members.' });
    },
    onError: (err: any) => {
      toast({ title: 'Error', description: err?.message || 'Failed to share subscription', variant: 'destructive' });
    }
  });

  // Unshare mutation
  const unshareSubscriptionMutation = useMutation({
    mutationFn: async (sharedId: string) => {
      if (!selectedGroupId) throw new Error('No group selected');
      await apiRequest('DELETE', `/api/family-groups/${selectedGroupId}/shared-subscriptions/${sharedId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/family-groups", selectedGroupId, "family-data"] });
      queryClient.invalidateQueries({ queryKey: ["/api/family-groups", selectedGroupId, "shared-subscriptions"] });
      toast({ title: 'Unshared', description: 'Subscription removed from family group.' });
    },
    onError: (err: any) => {
      toast({ title: 'Error', description: err?.message || 'Failed to unshare', variant: 'destructive' });
    }
  });

  const saveSplitMutation = useMutation({
    mutationFn: async ({ sharedId, userId, percentage }: { sharedId: string; userId: string; percentage: number }) => {
      if (!selectedGroupId) throw new Error('No group selected');
      const response = await apiRequest('POST', `/api/family-groups/${selectedGroupId}/shared-subscriptions/${sharedId}/cost-splits`, { userId, percentage });
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/family-groups", selectedGroupId, "cost-splits"] });
      queryClient.invalidateQueries({ queryKey: ["/api/family-groups", selectedGroupId, "family-data"] });
      toast({ title: 'Cost split saved', description: 'The family cost allocation was updated.' });
    },
    onError: (error: any) => toast({ title: 'Could not save split', description: error?.message || 'Only the host can update cost splits.', variant: 'destructive' }),
  });

  // Toggle family data view mutation
  const toggleFamilyDataMutation = useMutation({
    mutationFn: async (showFamilyData: boolean) => {
      const response = await apiRequest("PUT", `/api/family-groups/${selectedGroupId}/settings`, {
        // API expects snake_case key
        show_family_data: showFamilyData,
      });
      return response.json();
    },
    onSuccess: (data) => {
      console.log('[toggleFamilyData] Success:', data);
      // Update cache with new settings data - ensure we capture the full response
      const settingsData = {
        show_family_data: data?.show_family_data ?? false,
        family_group_id: selectedGroupId,
        owner_id: data?.owner_id,
      };
      queryClient.setQueryData(
        ["/api/family-groups", selectedGroupId, "settings"],
        settingsData
      );
      // Invalidate family data to force refetch
      queryClient.invalidateQueries({ queryKey: ["/api/family-groups", selectedGroupId, "family-data"] });
      
      toast({
        title: "Settings updated",
        description: data?.show_family_data 
          ? "Now viewing combined family data."
          : "Now viewing personal data only.",
      });
    },
    onError: (error: any) => {
      console.error('[toggleFamilyData] Error:', error);
      toast({
        title: "Error",
        description: error?.message || "Failed to update settings",
        variant: "destructive",
      });
    },
  });

  const selectedGroup = groups.find(g => g.id === selectedGroupId);
  const ownedGroups = groups.filter((g) => g.ownerId === user?.id);
  const canCreateGroup = ownedGroups.length < 1;
  const canAddMember = members.length < 5;
  const familyMembers = Array.from(new Map(
    [
      ...members,
      ...(familyData?.members || []),
      ...allSharedSubscriptions
        .map((shared: any) => shared?.shared_with_user_id || shared?.sharedWithUserId)
        .filter(Boolean)
        .map((memberId: string) => ({ userId: memberId })),
      ...costSplits
        .map((split: any) => split?.userId || split?.user_id)
        .filter(Boolean)
        .map((memberId: string) => ({ userId: memberId })),
      ...costSplitMembers,
    ]
      .map((member: any) => [member?.userId || member?.user_id, member] as const)
      .filter(([memberId]) => Boolean(memberId))
  ).values());
  const memberLookup = familyMembers.reduce((acc, member: any) => {
    const uid = member.userId ?? member.user_id;
    if (uid) acc[uid] = member;
    return acc;
  }, {} as Record<string, any>);
  const splitMemberIds = new Set<string>();
  if (splitDialogShared?.subscription?.id) {
    allSharedSubscriptions
      .filter((shared: any) => String(shared.subscription_id) === String(splitDialogShared.subscription.id))
      .map((shared: any) => shared.shared_with_user_id || shared.sharedWithUserId)
      .filter(Boolean)
      .forEach((memberId: string) => splitMemberIds.add(String(memberId)));
    costSplits
      .filter((split: any) => String(split.sharedSubscriptionId) === String(splitDialogShared.id))
      .map((split: any) => split.userId || split.user_id)
      .filter(Boolean)
      .forEach((memberId: string) => splitMemberIds.add(String(memberId)));
  }
  const splitMembers = Array.from(splitMemberIds).map((memberId) =>
    memberLookup[memberId] || { userId: memberId }
  );
  const costDashboard = allSharedSubscriptions.map((shared: any) => {
    const subscription = shared.subscription;
    const splits = costSplits.filter((split: any) => split.sharedSubscriptionId === shared.id);
    return { shared, subscription, splits };
  }).filter((row: any) => row.subscription && row.splits.length > 0);
  const memberCostTotals = familyMembers.reduce((totals: Record<string, number>, member: any) => {
    const memberId = member.userId || member.user_id;
    if (memberId) totals[String(memberId)] = 0;
    return totals;
  }, {});
  costDashboard.forEach(({ subscription, splits }) => splits.forEach((split: any) => {
    const splitUserId = split.userId || split.user_id;
    if (splitUserId && Object.prototype.hasOwnProperty.call(memberCostTotals, String(splitUserId))) {
      memberCostTotals[String(splitUserId)] += Number(subscription.amount || 0) * Number(split.percentage || 0) / 100;
    }
  }));

  return (
    <div className="space-y-4">
      {familyInvitations.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/60">
          <CardHeader>
            <CardTitle className="text-base">Family invitations</CardTitle>
            <CardDescription>Accept an invitation before joining a family group.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {familyInvitations.map((invitation: any) => (
              <div key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 rounded border bg-background p-3">
                <div>
                  <p className="text-sm font-medium">{invitation.groupName}</p>
                  <p className="text-xs text-muted-foreground">Invitation for {invitation.inviteeEmail}</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => respondToInvitationMutation.mutate({ invitationId: invitation.id, action: "accept" })} disabled={respondToInvitationMutation.isPending}>Accept</Button>
                  <Button size="sm" variant="outline" onClick={() => respondToInvitationMutation.mutate({ invitationId: invitation.id, action: "decline" })} disabled={respondToInvitationMutation.isPending}>Decline</Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      {/* Create New Group */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5" />
            Family Groups
          </CardTitle>
          <CardDescription>Create and optimize family subscription sharing</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* New Group Form */}
          <div className="flex gap-2">
            <Input
              placeholder="Family group name (e.g., 'My Family')"
              value={newGroupName}
              onChange={(e) => {
                setNewGroupName(e.target.value);
                if (showCreateGroupLimitError) setShowCreateGroupLimitError(false);
              }}
              onKeyPress={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (!newGroupName) return;
                  if (!canCreateGroup) {
                    setShowCreateGroupLimitError(true);
                    return;
                  }
                  setShowCreateGroupLimitError(false);
                  createGroupMutation.mutate(newGroupName);
                }
              }}
            />
            <Button
              onClick={() => {
                if (!newGroupName) return;
                if (!canCreateGroup) {
                  setShowCreateGroupLimitError(true);
                  return;
                }
                setShowCreateGroupLimitError(false);
                createGroupMutation.mutate(newGroupName);
              }}
              disabled={!newGroupName || createGroupMutation.isPending}
            >
              <Plus className="h-4 w-4 mr-2" />
              Create
            </Button>
          </div>
          {showCreateGroupLimitError && (
            <p className="text-sm text-red-600">
              You can only create 1 family group.
            </p>
          )}

          {/* Groups List */}
          {groupsLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : groups.length === 0 ? (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                No family groups yet. Create one to start sharing subscriptions!
              </AlertDescription>
            </Alert>
          ) : (
            <div className="space-y-2">
              {groups.map((group) => (
                <div
                  key={group.id}
                  onClick={() => setSelectedGroupId(group.id)}
                  className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                    selectedGroupId === group.id
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-primary/50"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-medium">{group.name}</div>
                      <div className="text-sm text-muted-foreground">
                        {group.memberCount || 0} members
                      </div>
                    </div>
                    {group.ownerId === user?.id && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setGroupToDelete(group);
                          setDeleteDialogOpen(true);
                          setDeleteConfirmText("");
                        }}
                        disabled={deleteGroupMutation.isPending}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Selected Group Details */}
      {selectedGroup && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base"><Wallet className="h-4 w-4" />Family cost split</CardTitle>
              <CardDescription>{isOwner ? 'You control how each shared subscription is divided.' : 'The host controls how shared subscription costs are divided.'}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {familyMembers.map((member: any) => {
                  const memberId = member.userId || member.user_id;
                  return <div key={memberId} className="rounded-lg border bg-muted/30 p-3"><div className="text-sm font-medium">{getMemberDisplayName(member)}</div><div className="mt-1 text-lg font-semibold">{formatAmount(memberCostTotals[String(memberId)] || 0)}</div><div className="text-xs text-muted-foreground">Assigned shared costs</div></div>;
                })}
              </div>
              {costDashboard.length === 0 ? <p className="text-sm text-muted-foreground">Share a subscription to start assigning costs.</p> : <div className="space-y-2">{costDashboard.map(({ shared, subscription, splits }: any) => <div key={shared.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border p-3"><div className="min-w-0"><div className="break-words text-sm font-medium">{subscription.name}</div><div className="text-xs text-muted-foreground">{formatAmount(subscription.amount || 0, subscription.currency as Currency)} total</div></div><div className="flex flex-wrap items-center gap-2 text-xs">{splits.length === 0 ? <span className="text-muted-foreground">Not assigned</span> : splits.map((split: any) => <Badge key={split.userId}>{getMemberDisplayName(memberLookup[split.userId] || { userId: split.userId }, false)} {split.percentage}%</Badge>)}{isOwner && <Button size="sm" variant="outline" onClick={() => { setSplitDialogShared({ ...shared, subscription }); setSplitValues(Object.fromEntries(splits.map((split: any) => [split.userId, String(split.percentage)]))); }}>Edit split</Button>}</div></div>)}</div>}
            </CardContent>
          </Card>
          <div className="grid gap-4 md:grid-cols-2">
            {/* Members */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Family Members</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <Alert className="bg-blue-50 border-blue-200">
                <AlertCircle className="h-4 w-4 text-blue-600" />
                <AlertDescription className="text-blue-900 text-sm">
                  <strong>Note:</strong> The user must already have an account and accept the invitation before they join your family group.
                </AlertDescription>
              </Alert>

              {/* Add Member Form */}
              {isOwner ? (
                <>
                  <div className="flex gap-2">
                    <Input
                      placeholder="Member email or ID"
                      value={newMemberEmail}
                      onChange={(e) => setNewMemberEmail(e.target.value)}
                      onKeyPress={(e) => {
                        if (e.key === 'Enter' && newMemberEmail) {
                          addMemberMutation.mutate(newMemberEmail);
                        }
                      }}
                    />
                    <Button
                      onClick={() => newMemberEmail && addMemberMutation.mutate(newMemberEmail)}
                      disabled={!newMemberEmail || addMemberMutation.isPending || !canAddMember}
                      size="sm"
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                  {!canAddMember && (
                    <p className="text-sm text-red-600">
                      This family group can contain up to 5 people.
                    </p>
                  )}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Only the family owner can add or remove members.
                </p>
              )}

              {/* Members List */}
              {membersLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                </div>
              ) : members.length === 0 ? (
                <p className="text-sm text-muted-foreground">No members yet</p>
              ) : (
                <div className="space-y-2">
                  {members.map((member, index) => (
                    <div key={member.id || member.userId || (member as any).user_id || (member as any).email || `member-${index}`} className="flex items-center justify-between p-2 rounded bg-muted/50">
                      <div className="flex items-center gap-2 flex-1">
                        <Badge variant="outline">
                          <span className="inline-flex items-center gap-1">
                            {member.role === 'owner'
                              ? <Crown className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                              : <UserRound className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />}
                            {member.role === 'owner' ? 'Owner' : 'Member'}
                          </span>
                        </Badge>
                        <div className="flex flex-col gap-1 flex-1">
                          <span className="text-sm font-medium">
                            {getMemberDisplayName(member)}
                          </span>
                          {((member as any).subscription) && (
                            <span className="text-xs text-muted-foreground">
                              Plan: <span className="font-medium capitalize">{(member as any).subscription.plan_type}</span> • 
                              Status: <span className="font-medium capitalize">{(member as any).subscription.status}</span>
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        {isOwner && member.userId !== user?.id && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setSelectedMemberId(member.userId)}
                              title="View subscriptions and insights"
                            >
                              <Eye className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => removeMemberMutation.mutate(member.id)}
                              disabled={removeMemberMutation.isPending}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

        </div>

        {/* Family Data View Settings */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">View Combined Family Data</CardTitle>
            <CardDescription>
              Toggle to see all your family members' subscriptions, spending, and insights combined on your main dashboard
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {settingsError && (
              <Alert className="border-red-200 bg-red-50">
                <AlertCircle className="h-4 w-4 text-red-600" />
                <AlertDescription className="text-red-800">
                  Failed to load family settings: {settingsError.message}
                </AlertDescription>
              </Alert>
            )}
            
            {settingsLoading ? (
              <Skeleton className="h-20 w-full" />
            ) : isOwner ? (
              <div className="flex items-center justify-between p-3 rounded border">
                <div>
                  <div className="font-medium">Show Family Data</div>
                  <div className="text-sm text-muted-foreground">
                    {effectiveShowFamilyData
                      ? "✓ You're viewing combined family data"
                      : "Your personal data only"}
                  </div>
                </div>
                <Button
                  variant={effectiveShowFamilyData ? "default" : "outline"}
                  size="sm"
                  onClick={() => {
                    console.log('[toggle] Current show_family_data:', familySettings?.show_family_data);
                    if (!hasPaidFamilyAccess) {
                      toast({
                        title: 'Upgrade required',
                        description: 'Show Family Data is available on Premium and Family plans.',
                        variant: 'destructive',
                      });
                      return;
                    }
                    toggleFamilyDataMutation.mutate(!familySettings?.show_family_data);
                  }}
                  disabled={toggleFamilyDataMutation.isPending || settingsLoading || !isOwner}
                >
                  {toggleFamilyDataMutation.isPending ? "Updating..." : (familySettings?.show_family_data ? "Disable" : "Enable")}
                </Button>
              </div>
            ) : (
              <div className="p-3 rounded border bg-muted/40 text-sm text-muted-foreground">
                Only the family owner can manage the combined family view.
              </div>
            )}

            {isOwner && (
              <div className="border-t pt-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-semibold">Share subscriptions</h3>
                    <p className="text-sm text-muted-foreground">Select subscriptions to share with your family group.</p>
                  </div>
                </div>

                {availableToShareFinal.length === 0 ? (
                  <p className="mt-3 text-sm text-muted-foreground">No subscriptions are available to share right now.</p>
                ) : (
                  <div className="mt-4 space-y-3">
                    {availableToShareFinalFiltered.map((sub) => {
                      const ownerId = (sub as any).userId ?? (sub as any).user_id;
                      const ownerMember = memberLookup[ownerId];
                      const ownerEmail = getMemberDisplayName(ownerMember || { userId: ownerId }, false);
                      const isOwnSubscription = ownerId === user?.id;
                      return (
                        <div key={(sub as any).id ?? (sub as any).subscription_id ?? sub.name} className="flex items-center justify-between p-3 rounded border bg-muted/50">
                          <div>
                            <div className="font-medium">{sub.name}</div>
                            <div className="text-sm text-muted-foreground">
                              {formatAmount(sub.amount ?? 0, (sub.currency as Currency) || 'USD')} / {sub.frequency}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              Owned by: {isOwnSubscription ? 'You' : ownerEmail}
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setSubscriptionToShare(sub);
                              setSelectedMembersToShareWith([]);
                              setShareDialogOpen(true);
                            }}
                            disabled={shareSubscriptionMutation.isPending}
                          >
                            Share
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="border-t pt-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-base font-semibold">Shared subscriptions</h3>
                      <p className="text-sm text-muted-foreground">
                        Remove a shared subscription from the family group when you no longer want it shared.
                      </p>
                    </div>
                  </div>

                  {sharedSubscriptionsLoading ? (
                    <div className="space-y-2 mt-4">
                      <Skeleton className="h-10 w-full" />
                      <Skeleton className="h-10 w-full" />
                    </div>
                  ) : allSharedSubscriptions.length === 0 ? (
                    <p className="mt-3 text-sm text-muted-foreground">No subscriptions are currently shared.</p>
                  ) : (
                    <div className="mt-4 space-y-3">
                      {allSharedSubscriptions.map((shared) => (
                            <div key={shared.id ?? shared.subscription_id ?? shared.subscription?.id ?? shared.subscription?.name} className="flex items-center justify-between p-3 rounded border bg-muted/50">
                              <div>
                                <div className="font-medium">{shared.subscription?.name || 'Shared subscription'}</div>
                            <div className="flex items-center gap-2 mt-1 text-sm text-muted-foreground">
                              {shared.subscription?.status && (
                                <Badge variant={shared.subscription.status === 'active' ? 'default' : 'secondary'}>
                                  {shared.subscription.status}
                                </Badge>
                              )}
                              <span>
                                Shared by {
                                  getMemberDisplayName(
                                    memberLookup[shared.shared_by_user_id ?? shared.sharedByUserId ?? shared.sharedBy] ||
                                    { userId: shared.shared_by_user_id ?? shared.sharedByUserId ?? shared.sharedBy, email: shared.owner?.email ?? shared.owner?.user_email },
                                    false,
                                  )
                                }
                              </span>
                            </div>
                          </div>
                          {isOwner && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => unshareSubscriptionMutation.mutate(shared.id)}
                              disabled={unshareSubscriptionMutation.isPending}
                            >
                              Unshare
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
        </>
      )}

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="w-full max-w-[min(calc(100vw-2rem),28rem)]" aria-describedby="delete-group-desc">
          <DialogHeader>
            <DialogTitle className="text-red-600">Delete Family Group</DialogTitle>
            <DialogDescription id="delete-group-desc">
              This action cannot be undone. All members will be removed from this family group, but their personal subscription data will remain.
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-4">
            <Alert className="border-red-200 bg-red-50">
              <AlertCircle className="h-4 w-4 text-red-600" />
              <AlertDescription className="text-red-800">
                <strong>Warning:</strong> Deleting "{groupToDelete?.name}" will:
                <ul className="list-disc list-inside mt-2 ml-2 text-sm space-y-1">
                  <li>Remove all members from the family group</li>
                  <li>Delete shared subscription assignments</li>
                  <li>Keep each member's personal subscription data</li>
                </ul>
              </AlertDescription>
            </Alert>

            <div className="space-y-2">
              <label className="text-sm font-medium">
                Type "delete" to confirm deletion of "{groupToDelete?.name}":
              </label>
              <Input
                placeholder='Type "delete"'
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setDeleteDialogOpen(false);
                setGroupToDelete(null);
                setDeleteConfirmText("");
              }}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteConfirmText !== "delete" || deleteGroupMutation.isPending}
              onClick={() => {
                if (groupToDelete) {
                  deleteGroupMutation.mutate(groupToDelete.id, {
                    onSuccess: () => {
                      setDeleteDialogOpen(false);
                      setGroupToDelete(null);
                      setDeleteConfirmText("");
                    },
                  });
                }
              }}
            >
              Delete Family Group
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Member Details Dialog */}
      <Dialog open={!!selectedMemberId} onOpenChange={(open) => !open && setSelectedMemberId(null)}>
        <DialogContent className="w-full max-w-[min(calc(100vw-2rem),64rem)] max-h-[calc(100vh-2rem)] overflow-y-auto" aria-describedby="member-details-desc">
          <DialogHeader>
            <DialogTitle>Member Details</DialogTitle>
            <DialogDescription id="member-details-desc">
              View {members.find(m => m.userId === selectedMemberId)?.email || 'this family member'}'s subscriptions and insights
            </DialogDescription>
          </DialogHeader>

          {!memberData ? (
            <div className="space-y-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : (
            <div className="space-y-6">
              {/* Member's Subscriptions */}
              <div>
                <h3 className="font-semibold text-base mb-3">Subscriptions</h3>
                {memberData.subscriptions && memberData.subscriptions.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2">
                    {memberData.subscriptions
                      .filter((sub: any) => !isSubscriptionDeleted(sub))
                      .map((sub: any) => (
                        <div key={sub.id} className="flex items-center justify-between p-3 rounded border">
                          <div>
                            <div className="font-medium">{sub.name}</div>
                            <div className="text-sm text-muted-foreground">
                              {formatAmount(sub.amount, sub.currency as Currency)} / {sub.frequency}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge variant={sub.status === 'active' ? 'default' : 'secondary'}>
                              {sub.status}
                            </Badge>
                            </div>
                        </div>
                      ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">No subscriptions</p>
                )}
              </div>

              {/* Member's Spending */}
              <div>
                <h3 className="font-semibold text-base mb-3">Spending This Month</h3>
                {memberData.spending && memberData.spending.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2">
                    {memberData.spending.map((month: any, idx: number) => (
                      <div key={idx} className="flex items-center justify-between p-3 rounded border">
                        <div className="font-medium">{month.month}</div>
                        <div className="text-lg font-semibold">
                          {formatAmount(month.total, 'USD')}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">No spending data</p>
                )}
              </div>

                {/* Member Cost-per-use Analysis (computed locally if server doesn't provide) */}
                <div className="mt-4">
                  <h3 className="font-semibold text-base mb-3">Cost Per Use</h3>
                  {!memberData?.subscriptions || memberData.subscriptions.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No subscription data</p>
                  ) : (
                    <CostPerUse
                      analyses={computeCostPerUseFromSubs(
                        memberData.subscriptions.filter((s: any) => s && !isSubscriptionDeleted(s)),
                        familyData?.timeZone
                      )}
                      isLoading={false}
                    />
                  )}
                </div>

              {/* Spending by Category */}
              {memberData.byCategory && memberData.byCategory.length > 0 && (
                <div>
                  <h3 className="font-semibold text-base mb-3">By Category</h3>
                  <div className="grid grid-cols-1 gap-2">
                    {memberData.byCategory.map((cat: any, idx: number) => (
                      <div key={idx} className="flex items-center justify-between p-3 rounded border">
                        <div className="flex items-center gap-2 flex-1">
                          <div className="capitalize font-medium flex-1">{cat.category}</div>
                          <div className="text-sm text-muted-foreground">{cat.count} subscriptions</div>
                        </div>
                        <div className="text-lg font-semibold">
                          {formatAmount(cat.amount, 'USD')}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Insights & Recommendations */}
              {memberData.recommendations && memberData.recommendations.length > 0 && (
                <div>
                  <h3 className="font-semibold text-base mb-3">Recommendations</h3>
                  <div className="space-y-2">
                    {memberData.recommendations.map((rec: any, idx: number) => (
                      <Alert key={idx} className="border-blue-200 bg-blue-50">
                        <AlertCircle className="h-4 w-4 text-blue-600" />
                        <AlertDescription className="text-blue-900">
                          {rec.title}
                        </AlertDescription>
                      </Alert>
                    ))}
                  </div>
                </div>
              )}

              {/* Behavioral Insights */}
              {memberData.behavioral && memberData.behavioral.length > 0 && (
                <div>
                  <h3 className="font-semibold text-base mb-3">Insights</h3>
                  <div className="space-y-2">
                    {memberData.behavioral.map((insight: any, idx: number) => (
                      <Alert key={idx} className="border-amber-200 bg-amber-50">
                        <AlertCircle className="h-4 w-4 text-amber-600" />
                        <AlertDescription className="text-amber-900">
                          {insight.description || insight.title}
                        </AlertDescription>
                      </Alert>
                    ))}
                  </div>
                </div>
              )}

              {/* Dashboard Metrics */}
              {memberData.metrics && (
                <div>
                  <h3 className="font-semibold text-base mb-3">Summary</h3>
                  <div className="grid grid-cols-2 gap-3">
                    <Card>
                      <CardContent className="pt-4">
                        <div className="text-2xl font-bold">
                          {formatAmount(memberData.metrics.totalMonthlySpending || 0, 'USD')}
                        </div>
                        <div className="text-sm text-muted-foreground">Monthly Spending</div>
                      </CardContent>
                    </Card>
                    <Card>
                      <CardContent className="pt-4">
                        <div className="text-2xl font-bold">
                          {memberData.subscriptions?.length || 0}
                        </div>
                        <div className="text-sm text-muted-foreground">Active Subscriptions</div>
                      </CardContent>
                    </Card>
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedMemberId(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Share Subscription Dialog */}
      <Dialog open={shareDialogOpen} onOpenChange={setShareDialogOpen}>
        <DialogContent className="w-full max-w-[min(calc(100vw-2rem),28rem)]" aria-describedby="share-sub-desc">
          <DialogHeader>
            <DialogTitle>Share Subscription</DialogTitle>
            <DialogDescription id="share-sub-desc">
              Select which family members you want to share this subscription with.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            {subscriptionToShare && (
              <div className="p-3 bg-muted rounded border">
                <div className="font-medium">{subscriptionToShare.name}</div>
                <div className="text-sm text-muted-foreground">
                  {formatAmount(subscriptionToShare.amount ?? 0, (subscriptionToShare.currency as Currency) || 'USD')} / {subscriptionToShare.frequency}
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  Owned by: {getMemberDisplayName(memberLookup[subscriptionToShare.userId] || { userId: subscriptionToShare.userId }, false)}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <label className="text-sm font-medium">Share with family members:</label>
              <div className="space-y-2 max-h-40 overflow-y-auto">
                {familyMembers
                  .filter((member) => {
                    const mid = (member as any).userId ?? (member as any).user_id;
                    const subOwnerId = (subscriptionToShare as any)?.userId ?? (subscriptionToShare as any)?.user_id;
                    return String(mid) !== String(subOwnerId) && String(mid) !== String(selectedGroup?.ownerId);
                  })
                  .map((member, index) => {
                    const mid = (member as any).userId ?? (member as any).user_id;
                    return (
                      <label key={mid || (member as any).id || (member as any).email || `share-member-${index}`} className="flex items-center space-x-2">
                        <input
                          type="checkbox"
                          checked={selectedMembersToShareWith.includes(mid)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedMembersToShareWith([...selectedMembersToShareWith, mid]);
                            } else {
                              setSelectedMembersToShareWith(selectedMembersToShareWith.filter(id => id !== mid));
                            }
                          }}
                          className="rounded"
                        />
                        <span>{getMemberDisplayName(member, false)} {mid === user?.id ? '(You)' : ''}</span>
                      </label>
                    );
                  })}
              </div>
              {selectedMembersToShareWith.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  This will share {subscriptionToShare?.name} with {selectedMembersToShareWith.length} family member{selectedMembersToShareWith.length > 1 ? 's' : ''}.
                </p>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setShareDialogOpen(false);
                setSubscriptionToShare(null);
                setSelectedMembersToShareWith([]);
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (subscriptionToShare && selectedMembersToShareWith.length > 0) {
                  shareSubscriptionMutation.mutate({
                    subscriptionId: subscriptionToShare.id,
                    memberIds: selectedMembersToShareWith
                  });
                }
              }}
              disabled={selectedMembersToShareWith.length === 0 || shareSubscriptionMutation.isPending}
            >
              {shareSubscriptionMutation.isPending ? "Sharing..." : "Share"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!splitDialogShared} onOpenChange={(open) => !open && setSplitDialogShared(null)}>
        <DialogContent className="w-full max-w-[min(calc(100vw-2rem),28rem)]" aria-describedby="cost-split-desc">
          <DialogHeader>
            <DialogTitle>Set cost split</DialogTitle>
            <DialogDescription id="cost-split-desc">
              Decide how {splitDialogShared?.subscription?.name || 'this subscription'} is divided. Percentages should total 100%.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-4">
            {splitMembers.map((member: any) => {
              const memberId = member.userId || member.user_id;
              return <div key={memberId} className="flex items-center gap-3"><span className="min-w-0 flex-1 break-words text-sm">{getMemberDisplayName(member)}</span><Input className="w-24" type="number" min="0" max="100" step="1" value={splitValues[memberId] ?? ''} onChange={(event) => setSplitValues((current) => ({ ...current, [memberId]: event.target.value }))} /><span className="text-sm text-muted-foreground">%</span></div>;
            })}
            <p className={`text-sm ${Object.values(splitValues).reduce((total, value) => total + (Number(value) || 0), 0) === 100 ? 'text-green-600' : 'text-amber-600'}`}>
              Total: {Object.values(splitValues).reduce((total, value) => total + (Number(value) || 0), 0)}%
            </p>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setSplitDialogShared(null)}>Cancel</Button>
            <Button
              disabled={!splitDialogShared || saveSplitMutation.isPending || Object.values(splitValues).reduce((total, value) => total + (Number(value) || 0), 0) !== 100}
              onClick={async () => {
                if (!splitDialogShared) return;
                for (const [userId, value] of Object.entries(splitValues)) {
                  saveSplitMutation.mutate({ sharedId: splitDialogShared.id, userId, percentage: Number(value) || 0 });
                }
                setSplitDialogShared(null);
              }}
            >
              {saveSplitMutation.isPending ? 'Saving...' : 'Save split'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
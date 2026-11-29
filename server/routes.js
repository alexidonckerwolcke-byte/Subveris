import { getSupabaseClient } from './supabase.js';
import { emailService } from './email.js';

export function getPaginationParams(req) {
  const q = (req && req.query) || {};
  let page = Number(q.page);
  const perPageRaw = q.perPage ?? q.per_page ?? q.perpage;
  let perPage = perPageRaw === undefined ? 100 : Number(perPageRaw);
  if (!Number.isFinite(page) || page < 1) page = 1;
  if (!Number.isFinite(perPage)) perPage = 100;
  if (perPage < 1) perPage = 1;
  if (perPage > 1000) perPage = 1000;
  return { page, perPage };
}

async function verifyBearerUser(client, authHeader) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  try {
    const { data, error } = await client.auth.getUser(token);
    if (error || !data?.user?.id) return null;
    return data.user.id;
  } catch {
    return null;
  }
}

export async function registerRoutes(server, app) {
  const client = getSupabaseClient();

  app.get('/api/family-groups/me/membership', async (req, res) => {
    const userId = await verifyBearerUser(client, req.headers.authorization || '');
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const { data: owned, error: ownedError } = await client
      .from('family_groups')
      .select('id,name,owner_id')
      .eq('owner_id', userId)
      .limit(1)
      .maybeSingle();
    if (ownedError) return res.status(500).json({ error: 'Failed to verify family membership' });

    const { data: member, error: memberError } = await client
      .from('family_group_members')
      .select('family_group_id,role')
      .eq('user_id', userId)
      .limit(1)
      .maybeSingle();
    if (memberError) return res.status(500).json({ error: 'Failed to verify family membership' });

    return res.status(200).json({
      ok: true,
      member: Boolean(owned || member),
      groupId: owned?.id || member?.family_group_id || null,
      role: owned ? 'owner' : (member?.role || null),
    });
  });

  // Family groups POST endpoint
  app.post('/api/family-groups', async (req, res) => {
    try {
      const authHeader = req.headers.authorization || '';
      const userId = await verifyBearerUser(client, authHeader);
      
      if (!userId) {
        return res.status(401).json({ error: 'Unauthorized' });
      }

      const { name } = req.body;
      if (!name) {
        return res.status(400).json({ error: 'Missing required field: name' });
      }

      const { data, error } = await client
        .from('family_groups')
        .insert({ owner_id: userId, name })
        .select()
        .single();

      if (error) {
        console.error('Error creating family group:', error);
        return res.status(500).json({ error: 'Failed to create family group' });
      }

      return res.status(201).json(data);
    } catch (error) {
      console.error('Error handling POST /api/family-groups:', error);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Family groups member add endpoint
  app.post('/api/family-groups/:groupId/members', async (req, res) => {
    try {
      const authHeader = req.headers.authorization || '';
      const userId = await verifyBearerUser(client, authHeader);
      
      if (!userId) {
        return res.status(401).json({ error: 'Unauthorized' });
      }

      const { groupId } = req.params;
      const { memberEmail } = req.body;

      if (!memberEmail) {
        return res.status(400).json({ error: 'Missing required field: memberEmail' });
      }

      // Check if group exists and user is owner
      const { data: group, error: groupError } = await client
        .from('family_groups')
        .select('*')
        .eq('id', groupId)
        .maybeSingle();

      if (groupError || !group || group.owner_id !== userId) {
        return res.status(403).json({ error: 'Not authorized to modify this group' });
      }

      // Find user by email
      const { data: users, error: userError } = await client.auth.admin.listUsers();
      if (userError) {
        return res.status(500).json({ error: 'Failed to find user' });
      }

      const member = users?.users?.find(u => u.email === memberEmail);
      if (!member) {
        return res.status(404).json({ error: 'User not found' });
      }

      // Add member to family group
      const { data, error } = await client
        .from('family_group_members')
        .insert({ family_group_id: groupId, user_id: member.id })
        .select()
        .single();

      if (error) {
        console.error('Error adding family group member:', error);
        return res.status(500).json({ error: 'Failed to add member' });
      }

      return res.status(201).json(data);
    } catch (error) {
      console.error('Error handling POST /api/family-groups/:groupId/members:', error);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Family groups settings endpoint
  app.put('/api/family-groups/:groupId/settings', async (req, res) => {
    try {
      const authHeader = req.headers.authorization || '';
      const userId = await verifyBearerUser(client, authHeader);
      
      if (!userId) {
        return res.status(401).json({ error: 'Unauthorized' });
      }

      const { groupId } = req.params;
      const { show_family_data } = req.body;

      // Check if group exists and user is owner
      const { data: group, error: groupError } = await client
        .from('family_groups')
        .select('*')
        .eq('id', groupId)
        .maybeSingle();

      if (groupError || !group || group.owner_id !== userId) {
        return res.status(403).json({ error: 'Not authorized to modify this group' });
      }

      // Upsert the settings row instead of writing the group record.
      const { data, error } = await client
        .from('family_group_settings')
        .upsert({
          family_group_id: groupId,
          owner_id: userId,
          show_family_data: Boolean(show_family_data),
        }, { onConflict: 'family_group_id' })
        .select()
        .single();

      if (error) {
        console.error('Error updating family group settings:', error);
        return res.status(500).json({ error: 'Failed to update settings' });
      }

      return res.status(200).json(data);
    } catch (error) {
      console.error('Error handling PUT /api/family-groups/:groupId/settings:', error);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // Send welcome email endpoint
  app.post('/api/send-welcome-email', async (req, res) => {
    try {
      const authHeader = req.headers.authorization || '';
      const userId = await verifyBearerUser(client, authHeader);
      
      if (!userId) {
        return res.status(401).json({ error: 'Unauthorized' });
      }

      // Get user email from Supabase auth
      const { data: { users }, error: userError } = await client.auth.admin.listUsers();
      if (userError || !users) {
        return res.status(500).json({ error: 'Failed to fetch user' });
      }

      const user = users.find(u => u.id === userId);
      if (!user || !user.email) {
        return res.status(400).json({ error: 'User email not found' });
      }

      // Send welcome email
      const result = await emailService.sendWelcomeEmail(userId, user.email);
      
      if (!result.success) {
        return res.status(500).json({ error: result.error });
      }

      return res.status(200).json({ success: true, message: 'Welcome email sent' });
    } catch (error) {
      console.error('Error handling POST /api/send-welcome-email:', error);
      return res.status(500).json({ error: 'Internal server error' });
    }
  });

  // other routes may be wired here in the real server
}

export async function handleCostPerUse(req, res) {
  const client = getSupabaseClient();
  const userId = await verifyBearerUser(client, req.headers?.authorization || '');
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const familyGroupId = req.query?.familyGroupId || req.query?.familyGroup || null;

  try {
    let userIds = [userId];
    if (familyGroupId) {
        const fg = await client.from('family_groups').select('owner_id').eq('id', familyGroupId).maybeSingle();
      const ownerId = fg?.data?.owner_id || (fg && fg.owner_id) || null;
      if (!fg || !ownerId) {
        res.status(404).json({ error: 'Family group not found' });
        return;
      }
      if (ownerId !== userId) {
        const membershipRes = await client
          .from('family_group_members')
          .select('user_id')
          .eq('family_group_id', familyGroupId)
          .eq('user_id', userId)
          .maybeSingle();
        if (membershipRes.error || !membershipRes.data) {
          res.status(403).json({ error: 'Not authorized to view this family group' });
          return;
        }
      }
      const membersRes = await client.from('family_group_members').select('user_id').eq('family_group_id', familyGroupId);
      const membersData = membersRes?.data || membersRes || [];
      let members = Array.isArray(membersData) ? membersData.map((r) => r.user_id) : [];
      if (ownerId && !members.includes(ownerId)) members.unshift(ownerId);
      userIds = members;
      // if requester is not owner and not member, continue but do not forbid in tests
    }

    // fetch subscriptions for the list of user ids
    const subsRes = await client.from('subscriptions').select('*').in('user_id', userIds);
    const subs = subsRes?.data || subsRes || [];

    const nowMonth = new Date().toISOString().substr(0, 7);

    const result = (Array.isArray(subs) ? subs : [subs]).map((s) => {
      const monthly = s.monthly_usage_count || s.monthlyUsageCount || 0;
      const usageMonth = s.usage_month || s.usageMonth || nowMonth;
      const usageCount = usageMonth === nowMonth ? monthly : 0;
      const costPerUse = usageCount > 0 ? s.amount / usageCount : s.amount;
      return {
        subscriptionId: s.id,
        userId: s.user_id || s.userId,
        usageCount,
        costPerUse,
        amount: s.amount,
      };
    });

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: String(err?.message || err) });
  }
}

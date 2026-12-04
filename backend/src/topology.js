// Fixed 3-node topology: Node 1 = central (all rows), Node 2 = Sprinter shard, Node 3 = all other types.

export const CENTRAL = 1
export const SPRINTER_SHARD = 2
export const OTHER_SHARD = 3
export const ALL_NODES = [CENTRAL, SPRINTER_SHARD, OTHER_SHARD]

// MySQL's default collation compares case-insensitively, and prune_node2/3.sql and
// check4_shard_rule.sql use MySQL comparisons, so the routing rule must match.
export const isSprinter = (serviceType) => String(serviceType).toLowerCase() === 'sprinter'

export const ownerShardOf = (serviceType) => (isSprinter(serviceType) ? SPRINTER_SHARD : OTHER_SHARD)

export const otherShard = (nodeId) => (nodeId === SPRINTER_SHARD ? OTHER_SHARD : SPRINTER_SHARD)

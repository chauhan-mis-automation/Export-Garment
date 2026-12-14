import {
  BarChart3,
  BellRing,
  Boxes,
  ClipboardCheck,
  ClipboardList,
  Factory,
  FileSpreadsheet,
  FileText,
  FileUp,
  FlaskConical,
  Handshake,
  LayoutDashboard,
  Package,
  Receipt,
  Scissors,
  Settings,
  Ship,
  Shirt,
  Sparkles,
  ShoppingCart,
  CalendarClock,
  Calculator,
  Users,
  UserCog,
  Gauge,
  History,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react'

export type NavItem = {
  label: string
  path: string
  icon: LucideIcon
  /** Kaunse roles ko dikhe. Khaali = sabko. super_admin & director ko hamesha sab dikhta hai. */
  roles?: string[]
  /** Sidebar par count badge */
  badge?: 'followups' | 'approvals' | 'amendments' | 'samples'
  /** Sirf Super Admin (Director ko bhi nahi) */
  superOnly?: boolean
}

export type NavGroup = { title?: string; items: NavItem[] }

export const navGroups: NavGroup[] = [
  {
    items: [
      { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
      { label: 'Management MIS', path: '/mis', icon: Gauge, roles: ['director'] },
    ],
  },
  {
    title: 'Commercial',
    items: [
      { label: 'Enquiries & CRM', path: '/enquiries', icon: Handshake, roles: ['sales_manager', 'merchandiser'] },
      { label: 'Follow-ups & Meetings', path: '/follow-ups', icon: BellRing, roles: ['sales_manager'], badge: 'followups' },
      { label: 'Sales Reports', path: '/reports', icon: BarChart3, roles: ['sales_manager'] },
      { label: 'Quotations', path: '/quotations', icon: FileSpreadsheet, roles: ['sales_manager', 'merchandiser'], badge: 'approvals' },
      { label: 'Buyers', path: '/buyers', icon: Users, roles: ['sales_manager', 'merchandiser', 'accounts_manager', 'export_manager'] },
      { label: 'Orders', path: '/orders', icon: ClipboardList, roles: ['sales_manager', 'merchandiser', 'ppc_manager', 'accounts_manager'], badge: 'amendments' },
    ],
  },
  {
    title: 'Development',
    items: [
      { label: 'Sampling', path: '/sampling', icon: FlaskConical, roles: ['sales_manager', 'merchandiser', 'sampling_team'], badge: 'samples' },
      { label: 'Merchandising (T&A)', path: '/merchandising', icon: CalendarClock, roles: ['sales_manager', 'merchandiser', 'ppc_manager'] },
      { label: 'BOM & Costing', path: '/bom', icon: Calculator, roles: ['sales_manager', 'merchandiser', 'accounts_manager', 'purchase_manager', 'store_manager', 'ppc_manager', 'production_manager'] },
    ],
  },
  {
    title: 'Sourcing',
    items: [
      { label: 'Purchase', path: '/purchase', icon: ShoppingCart, roles: ['purchase_manager', 'store_manager', 'merchandiser', 'accounts_manager'] },
      { label: 'Inventory', path: '/inventory', icon: Boxes, roles: ['store_manager', 'purchase_manager', 'cutting_supervisor', 'merchandiser', 'ppc_manager', 'production_manager', 'qc_manager', 'accounts_manager'] },
    ],
  },
  {
    title: 'Factory',
    items: [
      { label: 'PPC', path: '/ppc', icon: Factory, roles: ['ppc_manager', 'production_manager', 'merchandiser', 'cutting_supervisor', 'qc_manager', 'store_manager', 'packing_team'] },
      { label: 'Cutting', path: '/cutting', icon: Scissors, roles: ['cutting_supervisor', 'production_manager', 'ppc_manager', 'merchandiser', 'qc_manager', 'store_manager', 'packing_team'] },
      { label: 'Sewing', path: '/sewing', icon: Shirt, roles: ['production_manager', 'ppc_manager', 'cutting_supervisor', 'merchandiser', 'qc_manager', 'store_manager', 'packing_team'] },
      { label: 'Finishing', path: '/finishing', icon: Sparkles, roles: ['packing_team', 'production_manager', 'qc_manager', 'merchandiser', 'ppc_manager', 'store_manager', 'export_manager'] },
      { label: 'Quality (QA/QC)', path: '/quality', icon: ClipboardCheck, roles: ['qc_manager', 'production_manager', 'merchandiser', 'ppc_manager', 'cutting_supervisor', 'store_manager', 'purchase_manager', 'packing_team', 'export_manager', 'accounts_manager'] },
      { label: 'FG & Packing', path: '/packing', icon: Package, roles: ['packing_team', 'export_manager', 'production_manager', 'qc_manager', 'merchandiser', 'ppc_manager', 'store_manager', 'accounts_manager'] },
    ],
  },
  {
    title: 'Export & Finance',
    items: [
      { label: 'Export & Dispatch', path: '/export', icon: Ship, roles: ['export_manager', 'merchandiser', 'accounts_manager', 'packing_team', 'sales_manager', 'qc_manager'] },
      { label: 'Accounts', path: '/accounts', icon: Receipt, roles: ['accounts_manager', 'export_manager', 'sales_manager', 'purchase_manager'] },
    ],
  },
  {
    title: 'Company',
    items: [
      { label: 'HR & Attendance', path: '/hr', icon: UserCog, roles: ['hr_manager', 'production_manager', 'ppc_manager', 'qc_manager'] },
      { label: 'Documents', path: '/documents', icon: FileText },
      { label: 'Import (Excel)', path: '/import', icon: FileUp, roles: ['sales_manager', 'purchase_manager', 'store_manager', 'merchandiser', 'hr_manager'] },
    ],
  },
  {
    title: 'Admin',
    items: [
      { label: 'Users & Roles', path: '/admin/users', icon: Settings, roles: ['super_admin'], superOnly: true },
      { label: 'Security & approvals', path: '/admin/security', icon: ShieldCheck, roles: ['super_admin'], superOnly: true },
      { label: 'Audit log', path: '/admin/audit', icon: History, roles: ['director'] },
    ],
  },
]

export function canSee(item: NavItem, roleCode?: string | null) {
  if (roleCode === 'super_admin') return true
  if (item.superOnly) return false
  if (roleCode === 'director') return true
  if (!item.roles) return true
  return !!roleCode && item.roles.includes(roleCode)
}

export const allNavItems = navGroups.flatMap((g) => g.items)

import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import ProtectedRoute from './components/ProtectedRoute'
import { allNavItems } from './config/nav'
import { AuthProvider } from './context/AuthContext'
import AppLayout from './layout/AppLayout'
import ComingSoonPage from './pages/ComingSoonPage'
import DashboardPage from './pages/DashboardPage'
import LoginPage from './pages/LoginPage'
import UsersRolesPage from './pages/admin/UsersRolesPage'
import RoleRoute from './components/RoleRoute'
import BuyersPage from './pages/buyers/BuyersPage'
import EnquiriesPage from './pages/enquiries/EnquiriesPage'
import EnquiryDetailPage from './pages/enquiries/EnquiryDetailPage'
import EnquiryFormPage from './pages/enquiries/EnquiryFormPage'
import FollowupsPage from './pages/followups/FollowupsPage'
import QuotationDetailPage from './pages/quotations/QuotationDetailPage'
import QuotationFormPage from './pages/quotations/QuotationFormPage'
import QuotationPrintPage from './pages/quotations/QuotationPrintPage'
import QuotationsPage from './pages/quotations/QuotationsPage'
import SalesReportsPage from './pages/reports/SalesReportsPage'
import OrderDetailPage from './pages/orders/OrderDetailPage'
import OrderFormPage from './pages/orders/OrderFormPage'
import OrdersPage from './pages/orders/OrdersPage'
import SampleDetailPage from './pages/sampling/SampleDetailPage'
import SampleFormPage from './pages/sampling/SampleFormPage'
import SamplesPage from './pages/sampling/SamplesPage'
import MerchandisingPage from './pages/merchandising/MerchandisingPage'
import OrderTnaPage from './pages/merchandising/OrderTnaPage'
import AuditLogPage from './pages/admin/AuditLogPage'
import SecurityPage from './pages/admin/SecurityPage'
import DocumentsPage from './pages/documents/DocumentsPage'
import ImportPage from './pages/import/ImportPage'
import MISPage from './pages/mis/MISPage'
import BomPage from './pages/bom/BomPage'
import BomDetailPage from './pages/bom/BomDetailPage'
import { BOM_VIEW_ROLES } from './lib/bom'
import PurchasePage from './pages/purchase/PurchasePage'
import PrPage from './pages/purchase/PrPage'
import RfqPage from './pages/purchase/RfqPage'
import PoPage from './pages/purchase/PoPage'
import GrnPage from './pages/purchase/GrnPage'
import PoPrintPage from './pages/purchase/PoPrintPage'
import InventoryPage from './pages/inventory/InventoryPage'
import IssuePage from './pages/inventory/IssuePage'
import CountPage from './pages/inventory/CountPage'
import LabelsPage from './pages/inventory/LabelsPage'
import { GRN_ROLES, PR_CREATE_ROLES, PUR_VIEW_ROLES } from './lib/purchase'
import { INV_VIEW_ROLES, STORE_ROLES } from './lib/inventory'
import PpcPage from './pages/ppc/PpcPage'
import CuttingPage from './pages/cutting/CuttingPage'
import CutOrderPage from './pages/cutting/CutOrderPage'
import BundleTicketsPage from './pages/cutting/BundleTicketsPage'
import SewingPage from './pages/sewing/SewingPage'
import { PROD_VIEW_ROLES } from './lib/production'
import QualityPage from './pages/quality/QualityPage'
import InspectionPage from './pages/quality/InspectionPage'
import InspectionPrintPage from './pages/quality/InspectionPrintPage'
import FinishingPage from './pages/finishing/FinishingPage'
import PackingPage from './pages/packing/PackingPage'
import CartonLabelsPage from './pages/packing/CartonLabelsPage'
import PackingListPage from './pages/packing/PackingListPage'
import { QC_VIEW_ROLES } from './lib/quality'
import { FIN_VIEW_ROLES, PACK_VIEW_ROLES } from './lib/packing'
import ExportPage from './pages/export/ExportPage'
import ShipmentPage from './pages/export/ShipmentPage'
import AccountsPage from './pages/accounts/AccountsPage'
import InvoicePage from './pages/accounts/InvoicePage'
import InvoicePrintPage from './pages/accounts/InvoicePrintPage'
import HRPage from './pages/hr/HRPage'
import PayslipPrintPage from './pages/hr/PayslipPrintPage'
import { HR_VIEW_ROLES, PAY_ROLES } from './lib/hr'
import { FIN_VIEW_ROLES as ACC_VIEW_ROLES, PAYABLE_VIEW_ROLES, SHIP_VIEW_ROLES } from './lib/export'

const TNA_VIEW = ['super_admin', 'director', 'sales_manager', 'merchandiser', 'ppc_manager']

const SMP_VIEW = ['super_admin', 'director', 'sales_manager', 'merchandiser', 'sampling_team']
const SMP_EDIT = ['super_admin', 'director', 'merchandiser', 'sampling_team']

const ORD_VIEW = ['super_admin', 'director', 'sales_manager', 'merchandiser', 'ppc_manager', 'accounts_manager']
const ORD_EDIT = ['super_admin', 'director', 'sales_manager', 'merchandiser']

const ENQ_VIEW = ['super_admin', 'director', 'sales_manager', 'merchandiser']
const ENQ_EDIT = ['super_admin', 'director', 'sales_manager']

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/quotations/:id/print"
            element={
              <ProtectedRoute>
                <RoleRoute allow={ENQ_VIEW}>
                  <QuotationPrintPage />
                </RoleRoute>
              </ProtectedRoute>
            }
          />

          <Route path="/purchase/po/:id/print" element={<ProtectedRoute><RoleRoute allow={PUR_VIEW_ROLES}><PoPrintPage /></RoleRoute></ProtectedRoute>} />
          <Route path="/accounts/invoices/:id/print" element={<ProtectedRoute><RoleRoute allow={ACC_VIEW_ROLES}><InvoicePrintPage /></RoleRoute></ProtectedRoute>} />
          <Route path="/hr/payslips" element={<ProtectedRoute><RoleRoute allow={PAY_ROLES}><PayslipPrintPage /></RoleRoute></ProtectedRoute>} />
          <Route path="/quality/:id/print" element={<ProtectedRoute><RoleRoute allow={QC_VIEW_ROLES}><InspectionPrintPage /></RoleRoute></ProtectedRoute>} />
          <Route path="/packing/labels" element={<ProtectedRoute><RoleRoute allow={PACK_VIEW_ROLES}><CartonLabelsPage /></RoleRoute></ProtectedRoute>} />
          <Route path="/packing/list" element={<ProtectedRoute><RoleRoute allow={PACK_VIEW_ROLES}><PackingListPage /></RoleRoute></ProtectedRoute>} />
          <Route path="/cutting/tickets" element={<ProtectedRoute><RoleRoute allow={PROD_VIEW_ROLES}><BundleTicketsPage /></RoleRoute></ProtectedRoute>} />
          <Route path="/inventory/labels" element={<ProtectedRoute><RoleRoute allow={INV_VIEW_ROLES}><LabelsPage /></RoleRoute></ProtectedRoute>} />

          <Route
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/orders" element={<RoleRoute allow={ORD_VIEW}><OrdersPage /></RoleRoute>} />
            <Route path="/orders/new" element={<RoleRoute allow={ORD_EDIT}><OrderFormPage key="new" mode="new" /></RoleRoute>} />
            <Route path="/orders/:id" element={<RoleRoute allow={ORD_VIEW}><OrderDetailPage /></RoleRoute>} />
            <Route path="/orders/:id/edit" element={<RoleRoute allow={ORD_EDIT}><OrderFormPage key="edit" mode="edit" /></RoleRoute>} />
            <Route path="/orders/:id/amend" element={<RoleRoute allow={ORD_EDIT}><OrderFormPage key="amend" mode="amend" /></RoleRoute>} />
            <Route path="/bom" element={<RoleRoute allow={BOM_VIEW_ROLES}><BomPage /></RoleRoute>} />
            <Route path="/bom/:id" element={<RoleRoute allow={BOM_VIEW_ROLES}><BomDetailPage /></RoleRoute>} />
            <Route path="/purchase" element={<RoleRoute allow={PUR_VIEW_ROLES}><PurchasePage /></RoleRoute>} />
            <Route path="/purchase/pr/new" element={<RoleRoute allow={PR_CREATE_ROLES}><PrPage /></RoleRoute>} />
            <Route path="/purchase/pr/:id" element={<RoleRoute allow={PUR_VIEW_ROLES}><PrPage /></RoleRoute>} />
            <Route path="/purchase/rfq/:id" element={<RoleRoute allow={PUR_VIEW_ROLES}><RfqPage /></RoleRoute>} />
            <Route path="/purchase/po/:id" element={<RoleRoute allow={PUR_VIEW_ROLES}><PoPage /></RoleRoute>} />
            <Route path="/purchase/po/:id/grn" element={<RoleRoute allow={GRN_ROLES}><GrnPage /></RoleRoute>} />
            <Route path="/inventory" element={<RoleRoute allow={INV_VIEW_ROLES}><InventoryPage /></RoleRoute>} />
            <Route path="/inventory/issue/new" element={<RoleRoute allow={STORE_ROLES}><IssuePage /></RoleRoute>} />
            <Route path="/inventory/count/:id" element={<RoleRoute allow={INV_VIEW_ROLES}><CountPage /></RoleRoute>} />
            <Route path="/ppc" element={<RoleRoute allow={PROD_VIEW_ROLES}><PpcPage /></RoleRoute>} />
            <Route path="/cutting" element={<RoleRoute allow={PROD_VIEW_ROLES}><CuttingPage /></RoleRoute>} />
            <Route path="/cutting/:id" element={<RoleRoute allow={PROD_VIEW_ROLES}><CutOrderPage /></RoleRoute>} />
            <Route path="/sewing" element={<RoleRoute allow={PROD_VIEW_ROLES}><SewingPage /></RoleRoute>} />
            <Route path="/quality" element={<RoleRoute allow={QC_VIEW_ROLES}><QualityPage /></RoleRoute>} />
            <Route path="/quality/new" element={<RoleRoute allow={QC_VIEW_ROLES}><InspectionPage /></RoleRoute>} />
            <Route path="/quality/:id" element={<RoleRoute allow={QC_VIEW_ROLES}><InspectionPage /></RoleRoute>} />
            <Route path="/finishing" element={<RoleRoute allow={FIN_VIEW_ROLES}><FinishingPage /></RoleRoute>} />
            <Route path="/hr" element={<RoleRoute allow={HR_VIEW_ROLES}><HRPage /></RoleRoute>} />
            <Route path="/packing" element={<RoleRoute allow={PACK_VIEW_ROLES}><PackingPage /></RoleRoute>} />
            <Route path="/export" element={<RoleRoute allow={SHIP_VIEW_ROLES}><ExportPage /></RoleRoute>} />
            <Route path="/export/:id" element={<RoleRoute allow={SHIP_VIEW_ROLES}><ShipmentPage /></RoleRoute>} />
            <Route path="/accounts" element={<RoleRoute allow={[...new Set([...ACC_VIEW_ROLES, ...PAYABLE_VIEW_ROLES])]}><AccountsPage /></RoleRoute>} />
            <Route path="/accounts/invoices/:id" element={<RoleRoute allow={ACC_VIEW_ROLES}><InvoicePage /></RoleRoute>} />
            <Route path="/mis" element={<RoleRoute allow={['super_admin', 'director']}><MISPage /></RoleRoute>} />
            <Route path="/documents" element={<DocumentsPage />} />
            <Route path="/import" element={<ImportPage />} />
            <Route path="/admin/audit" element={<RoleRoute allow={['super_admin', 'director']}><AuditLogPage /></RoleRoute>} />
            <Route path="/admin/security" element={<RoleRoute allow={['super_admin']}><SecurityPage /></RoleRoute>} />
            <Route path="/merchandising" element={<RoleRoute allow={TNA_VIEW}><MerchandisingPage /></RoleRoute>} />
            <Route path="/merchandising/orders/:id" element={<RoleRoute allow={TNA_VIEW}><OrderTnaPage /></RoleRoute>} />
            <Route path="/sampling" element={<RoleRoute allow={SMP_VIEW}><SamplesPage /></RoleRoute>} />
            <Route path="/sampling/new" element={<RoleRoute allow={SMP_EDIT}><SampleFormPage key="new" /></RoleRoute>} />
            <Route path="/sampling/:id" element={<RoleRoute allow={SMP_VIEW}><SampleDetailPage /></RoleRoute>} />
            <Route path="/sampling/:id/edit" element={<RoleRoute allow={SMP_EDIT}><SampleFormPage key="edit" /></RoleRoute>} />
            <Route path="/reports" element={<RoleRoute allow={ENQ_EDIT}><SalesReportsPage /></RoleRoute>} />
            <Route path="/quotations" element={<RoleRoute allow={ENQ_VIEW}><QuotationsPage /></RoleRoute>} />
            <Route path="/quotations/new" element={<RoleRoute allow={ENQ_EDIT}><QuotationFormPage /></RoleRoute>} />
            <Route path="/quotations/:id" element={<RoleRoute allow={ENQ_VIEW}><QuotationDetailPage /></RoleRoute>} />
            <Route path="/quotations/:id/edit" element={<RoleRoute allow={ENQ_EDIT}><QuotationFormPage /></RoleRoute>} />
            <Route path="/follow-ups" element={<RoleRoute allow={ENQ_EDIT}><FollowupsPage /></RoleRoute>} />
            <Route path="/enquiries" element={<RoleRoute allow={ENQ_VIEW}><EnquiriesPage /></RoleRoute>} />
            <Route path="/enquiries/new" element={<RoleRoute allow={ENQ_EDIT}><EnquiryFormPage /></RoleRoute>} />
            <Route path="/enquiries/:id" element={<RoleRoute allow={ENQ_VIEW}><EnquiryDetailPage /></RoleRoute>} />
            <Route path="/enquiries/:id/edit" element={<RoleRoute allow={ENQ_EDIT}><EnquiryFormPage /></RoleRoute>} />
            <Route
              path="/buyers"
              element={
                <RoleRoute allow={['super_admin', 'director', 'sales_manager', 'merchandiser', 'accounts_manager', 'export_manager']}>
                  <BuyersPage />
                </RoleRoute>
              }
            />
            <Route
              path="/admin/users"
              element={
                <RoleRoute allow={['super_admin']}>
                  <UsersRolesPage />
                </RoleRoute>
              }
            />
            {allNavItems
              .filter((i) => !['/dashboard', '/admin/users', '/buyers', '/enquiries', '/follow-ups', '/quotations', '/reports', '/orders', '/sampling', '/merchandising', '/bom', '/mis', '/documents', '/admin/audit', '/admin/security', '/purchase', '/inventory', '/ppc', '/cutting', '/sewing', '/quality', '/finishing', '/packing', '/export', '/accounts', '/hr', '/import'].includes(i.path))
              .map((i) => (
                <Route key={i.path} path={`${i.path}/*`} element={<ComingSoonPage />} />
              ))}
          </Route>

          {/* App khulte hi dashboard (login nahi hai to ProtectedRoute login par bhej dega) */}
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}

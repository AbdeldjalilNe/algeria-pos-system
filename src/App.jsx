import { Routes, Route, Navigate } from 'react-router-dom';
import AppLayout from './components/layout/AppLayout';
import PosView from './components/pos/PosView';
import InventoryView from './components/inventory/InventoryView';
import CustomersView from './components/customers/CustomersView';
import SuppliersView from './components/suppliers/SuppliersView';
import ReportsView from './components/reports/ReportsView';
import ZakatView from './components/zakat/ZakatView';
import SalesView from './components/sales/SalesView';
import SettingsView from './components/settings/SettingsView';
import BarcodesView from './components/barcodes/BarcodesView';
import AuditLogsView from './components/logs/AuditLogsView';
import PrintTemplate from './components/pos/PrintTemplate';
import BarcodePrintTemplate from './components/barcodes/BarcodePrintTemplate';
import LoginView from './components/auth/LoginView';
import LicenseLockScreen from './components/license/LicenseLockScreen';
import { useAppContext } from './context/AppProvider';

export default function App() {
  const { user, loading, licenseStatus } = useAppContext();

  if (loading) return null;

  // Enforce hardware-bound 50h evaluation / permanent license gate before app access
  if (licenseStatus?.locked) return <LicenseLockScreen />;

  // Check authentication
  if (!user) return <LoginView />;

  const isAdmin = user.role === 'ADMIN';

  return (
    <>
      <PrintTemplate />
      <BarcodePrintTemplate />
      <Routes>
        <Route path="/" element={<AppLayout />}>
          <Route index element={<PosView />} />
          <Route path="inventory" element={<InventoryView />} />
          <Route path="customers" element={<CustomersView />} />
          <Route path="suppliers" element={isAdmin ? <SuppliersView /> : <Navigate to="/" replace />} />
          <Route path="reports" element={isAdmin ? <ReportsView /> : <Navigate to="/" replace />} />
          <Route path="zakat" element={isAdmin ? <ZakatView /> : <Navigate to="/" replace />} />
          <Route path="sales" element={<SalesView />} />
          <Route path="barcodes" element={<BarcodesView />} />
          <Route path="logs" element={isAdmin ? <AuditLogsView /> : <Navigate to="/" replace />} />
          <Route path="settings" element={isAdmin ? <SettingsView /> : <Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </>
  );
}

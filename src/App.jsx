import { Routes, Route } from 'react-router-dom';
import AppLayout from './components/layout/AppLayout';
import PosView from './components/pos/PosView';
import InventoryView from './components/inventory/InventoryView';
import CustomersView from './components/customers/CustomersView';
import SuppliersView from './components/suppliers/SuppliersView';
import ReportsView from './components/reports/ReportsView';
import SalesView from './components/sales/SalesView';
import SettingsView from './components/settings/SettingsView';
import ExpensesView from './components/expenses/ExpensesView';
import BarcodesView from './components/barcodes/BarcodesView';
import AuditLogsView from './components/logs/AuditLogsView';
import PrintTemplate from './components/pos/PrintTemplate';
import BarcodePrintTemplate from './components/barcodes/BarcodePrintTemplate';
import LoginView from './components/auth/LoginView';
import { useAppContext } from './context/AppProvider';

export default function App() {
  const { user, loading } = useAppContext();

  if (loading) return null;

  // Check authentication
  if (!user) return <LoginView />;

  return (
    <>
      <PrintTemplate />
      <BarcodePrintTemplate />
      <Routes>
        <Route path="/" element={<AppLayout />}>
          <Route index element={<PosView />} />
          <Route path="inventory" element={<InventoryView />} />
          <Route path="customers" element={<CustomersView />} />
          <Route path="suppliers" element={<SuppliersView />} />
          <Route path="reports" element={<ReportsView />} />
          <Route path="sales" element={<SalesView />} />
          <Route path="expenses" element={<ExpensesView />} />
          <Route path="barcodes" element={<BarcodesView />} />
          <Route path="logs" element={<AuditLogsView />} />
          <Route path="settings" element={<SettingsView />} />
        </Route>
      </Routes>
    </>
  );
}

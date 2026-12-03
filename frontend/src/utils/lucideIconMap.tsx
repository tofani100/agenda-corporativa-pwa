import React from 'react';
import {
  ClipboardCheck,
  Tag,
  Package,
  ShoppingBag,
  Sparkles,
  AlertTriangle,
  Megaphone,
  Users,
  CreditCard,
  FileText,
  CalendarClock,
  Store,
  Truck,
  Shirt,
  Smartphone,
  CheckCircle2,
  LucideProps,
} from 'lucide-react';

export const TASK_ICON_OPTIONS: { name: string; label: string }[] = [
  { name: 'ClipboardCheck', label: 'Checklist / Rotina' },
  { name: 'Tag', label: 'Precificação / Cartaz' },
  { name: 'Store', label: 'Loja / Setor Lar' },
  { name: 'Shirt', label: 'Moda / Araras' },
  { name: 'Package', label: 'Estoque / Recebimento' },
  { name: 'CreditCard', label: 'Crediário / Caixa' },
  { name: 'Megaphone', label: 'Comunicado / Informe' },
  { name: 'Users', label: 'Equipe / Reunião' },
  { name: 'Smartphone', label: 'Eletrônicos / Digital' },
  { name: 'Truck', label: 'Logística / CD' },
  { name: 'FileText', label: 'Relatório / Planilha' },
  { name: 'AlertTriangle', label: 'Urgência Operacional' },
  { name: 'CalendarClock', label: 'Prazo / Agendamento' },
  { name: 'ShoppingBag', label: 'Vendas / Sacola' },
];

const ICON_MAP: Record<string, React.ComponentType<LucideProps>> = {
  ClipboardCheck,
  Tag,
  Package,
  ShoppingBag,
  Sparkles,
  AlertTriangle,
  Megaphone,
  Users,
  CreditCard,
  FileText,
  CalendarClock,
  Store,
  Truck,
  Shirt,
  Smartphone,
  CheckCircle2,
};

export function DynamicTaskIcon({
  name,
  ...props
}: { name?: string } & LucideProps): React.ReactElement {
  const IconComp = (name && ICON_MAP[name]) || ClipboardCheck;
  return <IconComp {...props} />;
}

import { paymentFormat, subscriberStatusMeta, SUBSCRIBER_TYPES, todayKyiv, type SubscriberCard } from "@gps_crm/shared";
import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "antd";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useCan } from "../../lib/session";
import {
  CardActions,
  DateText,
  DetailPage,
  EmptyValue,
  ExternalLink,
  FactList,
  LoadError,
  Money,
  NoAccess,
  StatusTag,
  type DetailTab,
  type Fact,
} from "../../ui";
import { ClientObjectsStatusModal } from "../objects/ClientObjectsStatusModal";
import { ClientObjectsTab } from "../objects/ClientObjectsTab";
import { ClientActivityTab } from "./ClientActivityTab";
import { ContactsTab } from "./ContactsTab";
import { ContractsTab } from "./ContractsTab";
import { PayersTab } from "./PayersTab";
import { CodeChangeModal, SubscriberEditDrawer, TariffChangeModal, TariffDateModal } from "./SubscriberForms";
import {
  archiveSubscriber,
  deleteSubscriber,
  fetchSubscriber,
  restoreSubscriber,
  subscriberKey,
} from "./subscribers.api";
import { datedTariffVersion, tariffVersionsOf, tariffVersionText } from "./subscriber-form";
import { useConfirmedAction, type PlannedAction } from "./useConfirmedAction";

const CARD_FORMS = ["edit", "tariff", "tariffDate", "suspend", "activate", "code"] as const;
type CardForm = (typeof CARD_FORMS)[number];
const isCardForm = (key: string): key is CardForm => (CARD_FORMS as readonly string[]).includes(key);
type RecordAction = "archive" | "restore" | "delete";

function factsOf(card: SubscriberCard): Fact[] {
  const { current: tariff, next } = tariffVersionsOf(card.tariffHistory, todayKyiv());
  return [
    { label: "ID", value: card.code },
    { label: "Тип", value: SUBSCRIBER_TYPES[card.type] },
    { label: "ЄДРПОУ / ІПН", value: card.taxId ?? <EmptyValue /> },
    { label: "Менеджер", value: card.managerName },
    { label: "Посилання на CRM", value: <ExternalLink href={card.crmUrl}>Відкрити</ExternalLink> },
    { label: "Програма", value: card.programName },
    { label: "Тариф", value: tariff ? tariffVersionText(tariff) : <EmptyValue /> },
    { label: "Ціна за тарифом", value: <Money kop={tariff?.priceKop} /> },
    // D96: managers read a bare «Діє з» as «оплачено до»
    { label: "Тариф діє з", value: <DateText value={tariff?.validFrom} /> },
    ...(next
      ? [
          {
            label: "Наступний тариф",
            value: (
              <>
                {tariffVersionText(next)}, <Money kop={next.priceKop} /> з <DateText value={next.validFrom} />
              </>
            ),
          },
        ]
      : []),
    { label: "Оплата", value: paymentFormat(card.graceDays) },
    { label: "Знижка", value: <Money kop={card.discountKop} /> },
    { label: "Договір діє до", value: <DateText value={card.contractValidUntil} /> },
    { label: "Об'єкти", value: objectCountsText(card) },
    { label: "Примітка", value: card.note ?? <EmptyValue /> },
  ];
}

const NO_BREAK_SPACE = "\u00a0";

// Each count keeps together on a phone, so the line breaks only between them (О3 made it longer)
function objectCountsText(card: SubscriberCard): string {
  const counts: [string, number][] = [
    ["активні", card.objectsActive],
    ["призупинені", card.objectsSuspended],
    ["на ремонті", card.objectsRepair],
    ["відключені", card.objectsDisconnected],
  ];
  return counts.map(([label, count]) => `${label}: ${count}`.replaceAll(" ", NO_BREAK_SPACE)).join(", ");
}

function planFor({ id, name }: SubscriberCard, key: RecordAction, onDeleted: () => void): PlannedAction {
  const plans: Record<RecordAction, PlannedAction> = {
    archive: {
      title: `Архівувати: ${name}?`,
      consequence: "Клієнт зникне зі списків разом з контактами й договорами. Повернути його можна з архіву.",
      actionLabel: "Архівувати",
      doneText: "Клієнт в архіві",
      run: () => archiveSubscriber(id),
    },
    restore: {
      title: `Відновити: ${name}?`,
      consequence: "Клієнт повернеться до роботи разом з усім, що було заархівовано з ним.",
      actionLabel: "Відновити",
      doneText: "Клієнта відновлено",
      run: () => restoreSubscriber(id),
    },
    delete: {
      title: `Видалити: ${name}?`,
      consequence: "Запис буде видалено назавжди, а його ID стане вільним.",
      actionLabel: "Видалити",
      doneText: "Клієнта видалено",
      isDanger: true,
      run: () => deleteSubscriber(id),
      onDone: onDeleted,
    },
  };
  return plans[key];
}

function useRecordActions(card: SubscriberCard) {
  const canArchive = useCan("records.archive");
  const canDelete = useCan("records.delete");
  const all: { key: RecordAction; label: string; isOn: boolean }[] = [
    { key: "archive", label: "Архівувати", isOn: canArchive && !card.isArchived },
    { key: "restore", label: "Відновити", isOn: canArchive && card.isArchived },
    { key: "delete", label: "Видалити", isOn: canDelete },
  ];
  return all.filter(({ isOn }) => isOn);
}

function SubscriberView({ card }: { card: SubscriberCard }) {
  const navigate = useNavigate();
  const canWrite = useCan("subscribers.write") && !card.isArchived;
  const canChangeCode = useCan("subscribers.code.change") && !card.isArchived;
  // К11 (D93): all the objects of the client at once, when there is one to change
  const canChangeStatus = useCan("objects.status.change") && !card.isArchived;
  const canReadActivity = useCan("activity.read");
  const recordActions = useRecordActions(card);
  // The card as the form was opened on it: a refetch must not move the version under what the person is reading
  const [opened, setOpened] = useState<{ form: CardForm; card: SubscriberCard } | null>(null);
  const confirm = useConfirmedAction();
  const openForm = (form: CardForm) => setOpened({ form, card });
  const closeForm = () => setOpened(null);
  const formCard = opened?.card ?? card;

  const tabs: DetailTab[] = [
    { key: "objects", label: "Об'єкти", render: () => <ClientObjectsTab card={card} /> },
    { key: "contacts", label: "Контакти", render: () => <ContactsTab card={card} /> },
    { key: "payers", label: "Платники", render: () => <PayersTab card={card} /> },
    { key: "contracts", label: "Договори", render: () => <ContractsTab card={card} /> },
    ...(canReadActivity
      ? [{ key: "activity", label: "Журнал дій", render: () => <ClientActivityTab subscriberId={card.id} /> }]
      : []),
  ];

  return (
    <>
      <DetailPage
        title={card.name}
        subtitle={
          <div className="detail-subtitle">
            <StatusTag
              status={subscriberStatusMeta(
                card.status,
                card.objectsActive + card.objectsSuspended + card.objectsRepair + card.objectsDisconnected,
                card.isArchived,
              )}
            />
          </div>
        }
        actions={
          <CardActions<CardForm | RecordAction>
            rowName={card.name}
            actions={[
              ...(canWrite
                ? [
                    { key: "edit" as const, label: "Змінити" },
                    { key: "tariff" as const, label: "Змінити тариф" },
                  ]
                : []),
              ...(canWrite && datedTariffVersion(card.tariffHistory, todayKyiv()).version
                ? [{ key: "tariffDate" as const, label: "Змінити дату тарифу" }]
                : []),
              ...(canChangeStatus && card.objectsActive > 0
                ? [{ key: "suspend" as const, label: "Призупинити об'єкти" }]
                : []),
              ...(canChangeStatus && card.objectsSuspended > 0
                ? [{ key: "activate" as const, label: "Активувати об'єкти" }]
                : []),
              ...(canChangeCode ? [{ key: "code" as const, label: "Змінити ID" }] : []),
              ...recordActions,
            ]}
            onAction={(key) => {
              if (isCardForm(key)) openForm(key);
              else confirm.ask(planFor(card, key, () => void navigate("/subscribers")));
            }}
          />
        }
        facts={<FactList items={factsOf(card)} />}
        tabs={tabs}
      />
      <SubscriberEditDrawer card={formCard} open={opened?.form === "edit"} onClose={closeForm} />
      <TariffChangeModal card={formCard} open={opened?.form === "tariff"} onClose={closeForm} />
      <TariffDateModal card={formCard} open={opened?.form === "tariffDate"} onClose={closeForm} />
      <CodeChangeModal card={formCard} open={opened?.form === "code"} onClose={closeForm} />
      {/* The live card: these send no version, and the count in the text follows what a refetch says */}
      <ClientObjectsStatusModal card={card} status="suspended" open={opened?.form === "suspend"} onClose={closeForm} />
      <ClientObjectsStatusModal card={card} status="active" open={opened?.form === "activate"} onClose={closeForm} />
      {confirm.dialog}
    </>
  );
}

function SubscriberScreen({ id }: { id: string }) {
  const card = useQuery({ queryKey: subscriberKey(id), queryFn: ({ signal }) => fetchSubscriber(id, signal) });
  if (!card.data)
    return card.error ? <LoadError error={card.error} onRetry={() => void card.refetch()} /> : <Skeleton active />;
  return <SubscriberView card={card.data} />;
}

export function SubscriberPage() {
  const canRead = useCan("subscribers.read");
  const { id = "" } = useParams();
  return canRead ? <SubscriberScreen key={id} id={id} /> : <NoAccess />;
}

import { normalizeSubscriberCode, parseMoneyToKop, type CreatedSubscriber, type SubscriberType } from "@gps_crm/shared";
import { Form, type FormInstance } from "antd";
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { FormDrawer } from "../../ui";
import { useRecordSave } from "../references/reference-form";
import { ContactFields } from "./ContactFields";
import { useOfferedCode } from "./SubscriberCodeField";
import type { CodeOffer } from "./subscriber-form";
import { DuplicatesNotice } from "./DuplicatesNotice";
import { PayerMethodFields } from "./PayerFields";
import { SubscriberFields, type SubscriberValues } from "./SubscriberFields";
import { createSubscriber, refreshClients } from "./subscribers.api";

const ANSWER_FIELDS = { discountKop: "discount" };
const FIRST_CONTACT_NAME = ["contact", "fullName"];

interface CreateValues extends Omit<SubscriberValues, "managerId"> {
  code: string;
  programId: string;
  tariffId: string;
  tariffValidFrom: string;
  contact: object;
  payer: object;
}

function createdText({ code }: CreatedSubscriber): string {
  return `Клієнта створено, ID ${code}`;
}

// The offer of the series goes as no ID at all: the server then takes the next free number, also when someone took
// this one meanwhile (К10 of D93). Typed small or with a space it is still the offer.
function toInput({ discount, code, ...values }: CreateValues, offer: CodeOffer | null): object {
  const isOffer = offer !== null && normalizeSubscriberCode(code) === offer.code;
  return { ...values, code: isOffer ? null : code, discountKop: parseMoneyToKop(discount) ?? 0 };
}

// contacts.md §11: a person is usually their own contact. What was typed there by hand stays, and that is told by the
// value: setFieldValue marks a field as touched, so the touched flag cannot say who wrote it
function useFirstContactName(form: FormInstance<CreateValues>, type: SubscriberType | undefined) {
  const name = Form.useWatch("name", form) as string | undefined;
  const lastFilled = useRef<string>(undefined);
  useEffect(() => {
    const field = FIRST_CONTACT_NAME as never;
    const contactName = form.getFieldValue(field) as string | undefined;
    if (type !== "B2C" || !name || (contactName && contactName !== lastFilled.current)) return;
    form.setFieldValue(field, name);
    lastFilled.current = name;
  }, [form, type, name]);
}

export function SubscriberCreateDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [form] = Form.useForm<CreateValues>();
  const navigate = useNavigate();
  const type = Form.useWatch("type", form) as SubscriberType | undefined;
  useFirstContactName(form, type);
  const offered = useOfferedCode(form, open);
  const save = useRecordSave((input: object) => createSubscriber(input), {
    form,
    renamed: ANSWER_FIELDS,
    isNew: true,
    addAnotherText: "Створити й додати ще",
    refresh: refreshClients,
    savedText: createdText,
    onDone: onClose,
    onSaved: ({ id }) => void navigate(`/subscribers/${id}`),
  });

  return (
    <FormDrawer
      {...save.modal}
      title="Новий клієнт"
      submitLabel="Створити"
      open={open}
      onSubmit={(values, isAddingAnother) => save.submit(toInput(values, offered.offer), isAddingAnother)}
    >
      <DuplicatesNotice />
      <SubscriberFields tariff={{ open, dateName: "tariffValidFrom", offered }} />
      <h3 className="form-section-title">Основна контактна особа</h3>
      <p className="form-note">
        Система сама позначить її основною й активною, вона отримуватиме повідомлення про оплату й технічні. Без
        власного посилання на CRM особа отримає посилання клієнта.
      </p>
      <ContactFields prefix={["contact"]} />
      <h3 className="form-section-title">Перший платник</h3>
      <p className="form-note">
        {type === "B2C" ? "ПІБ платника" : "Назва платника, повна назва юрособи для рахунку"} і податковий номер
        братимуться з даних клієнта. Змінити їх можна потім у вкладці «Платники».
      </p>
      <PayerMethodFields prefix={["payer"]} isFirst />
    </FormDrawer>
  );
}

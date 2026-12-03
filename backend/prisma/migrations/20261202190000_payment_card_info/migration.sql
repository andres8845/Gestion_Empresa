-- Datos mínimos del pago con tarjeta: últimos 4 dígitos y titular.
ALTER TABLE "payments" ADD COLUMN "card_last4" VARCHAR(4),
ADD COLUMN "card_holder" VARCHAR(80);
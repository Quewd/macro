INSERT INTO public."macro_user" ("id", "username", "email", "stripe_customer_id")
VALUES ('a1111111-1111-1111-1111-111111111111', 'user@user.example.com', 'user@user.example.com', 'stripe_id');

INSERT INTO public."User" ("id","email","stripeCustomerId","macro_user_id")
(SELECT 'macro|user@user.example.com', 'user@user.example.com','stripe_id', 'a1111111-1111-1111-1111-111111111111');

INSERT INTO public."Document" ("id","name","fileType", "owner")
(SELECT 'document-one', 'test_document_name','txt', 'macro|user@user.example.com');

INSERT INTO public."DocumentText" ("id","content","documentId","tokenCount")
(SELECT 1, 'test document text', 'document-one', 1);

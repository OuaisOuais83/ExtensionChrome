// The product shown in situation (plan 07-07, UI-SPEC P55 § 2, decision D103): one framed figure
// with Léa's generic chat on one side and Paul's real HopBrief decision card, his request to his
// Claude and the real « non vérifié » box on the other. It is a picture of the product, not the
// product: the stage is hidden from assistive technology and inert, holds no heading, link, button,
// input, image, script or id, and a sentence in the figcaption describes the whole scene.
//
// The chat is deliberately generic (speaker captions only): no Claude colour, typeface, logo or
// avatar (decision O3). Every address uses the reserved .example domain (RFC 2606), so no real
// mailbox is ever shown.
import { openInClaudePhrase } from "../core/claude-link.ts";
import { BrandMark } from "../ui/brand.tsx";
import { Card, DefinitionList, Icon, Tag } from "../ui/components.tsx";
import { fmtInt, fr } from "../ui/page.tsx";

export function DemoStage(props: { productName: string }) {
  const { productName } = props;
  return (
    <figure class="demo">
      <div class="demo-stage" aria-hidden="true" inert>
        <div class="demo-panel">
          <p class="demo-caption">
            {fr("Chez Léa, dans sa conversation avec Claude")}
          </p>
          <div class="chat">
            <div class="chat-msg chat-msg--user">
              {fr("Envoie le brief de la refonte du site à Paul.")}
            </div>
            <div class="chat-tool">
              <BrandMark size={16} />
              <span>
                {fr(`${productName} : brief envoyé à `)}
                <span class="nobr">paul@atelier-sud.example</span>
              </span>
            </div>
            <div class="chat-msg">
              {fr(
                `C'est fait. Paul verra le brief dans ses messages ${productName} et décidera de l'accepter.`,
              )}
            </div>
          </div>
        </div>
        <div class="demo-panel">
          <p class="demo-caption">
            {fr(`Chez Paul, sur ${productName} puis dans son Claude`)}
          </p>
          <div class="demo-step">
            <Card>
              <p>
                <strong>{fr("Vous avez reçu un message")}</strong>
              </p>
              <DefinitionList
                items={[
                  {
                    term: "De",
                    detail: (
                      <>
                        lea@studio-nord.example{" "}
                        <Tag variant="ok" icon="check">
                          Adresse vérifiée
                        </Tag>
                      </>
                    ),
                  },
                  { term: "Taille", detail: `${fmtInt(1240)} caractères` },
                ]}
              />
              <p>{fr("Le texte s'affiche après votre accord.")}</p>
              <div class="actions actions--pair">
                <span class="btn btn--secondary">Accepter ce message</span>
                <span class="btn btn--secondary">Refuser ce message</span>
              </div>
            </Card>
          </div>
          <div class="demo-step">
            <div class="chat">
              <div class="chat-msg chat-msg--user">
                {fr(openInClaudePhrase(productName))}
              </div>
            </div>
          </div>
          <div class="demo-step">
            <div class="untrusted">
              <p class="untrusted-label">
                <Icon name="user" />
                Écrit par{" "}
                <span class="untrusted-who" dir="auto">
                  Léa
                </span>
                , contenu non vérifié
              </p>
              <div class="untrusted-parts">
                <div class="untrusted-part">
                  <p class="untrusted-heading">Objectif</p>
                  <p class="untrusted-text" dir="auto">
                    {fr(
                      "Refondre la page d'accueil avant le 15 janvier, en gardant les textes actuels.",
                    )}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <figcaption>
        <span id="demo-legende">
          {fr("Un brief envoyé par Léa, reçu puis accepté par Paul.")}
        </span>{" "}
        <span class="sr-only">
          {fr(
            `Illustration. Léa demande à son Claude d'envoyer un brief à Paul. Paul voit l'adresse vérifiée de Léa et la taille du message, l'accepte, puis demande à son Claude de le lire. ${productName} le remet à ce Claude étiqueté comme contenu non vérifié.`,
          )}
        </span>
      </figcaption>
    </figure>
  );
}

import type { LabelSectionKey, Region, SharedRiskCategory } from "./types";

export interface TranslationDictionary {
  lang: "en" | "pt-BR";
  header: {
    subtitle: string;
    githubAriaLabel: string;
  };
  regionToggle: {
    ariaLabel: string;
    usTitle: string;
    brTitle: string;
  };
  hero: {
    title: string;
    subtitle: string;
  };
  search: {
    label: string;
    placeholder: string;
    limitPlaceholder: (max: number) => string;
    minCharsHint: (min: number) => string;
    searching: string;
    addedBadge: string;
    apiErrorFallback: string;
    networkError: string;
    emptyPrefix: string;
    emptySuffix: string;
    emptyExamples: [string, string];
    multiAddTitle: (count: number, names: string) => string;
    multiAddSubtitle: string;
    multiAddLoading: (count: number) => string;
    multiAddNotFound: (terms: string[]) => string;
  };
  checker: {
    selectedMedications: string;
    clearList: string;
    emptyList: string;
    removeDrugAriaLabel: (name: string) => string;
    tryExample: string;
    checkButton: string;
    checkingButton: string;
    minDrugsError: string;
    apiErrorFallback: string;
    networkError: string;
    hydratingFromUrl: string;
    unmatchedUrlDrugsWarning: (terms: string[]) => string;
    regionFallbackUnmatched: (names: string[]) => string;
  };
  results: {
    ariaLabel: string;
    dossierTitle: string;
    copyLink: string;
    linkCopied: string;
    exportPdf: string;
    printSubtitle: string;
    dossierDescriptionBefore: string;
    dossierDescriptionAfter: string;
    pairsAnalyzed: string;
    mentionsFound: string;
    boxedWarnings: string;
    rateLimitTitle: string;
    missingLabelsTitle: string;
    missingLabelFallback: string;
    missingLabelReasons: Record<
      "NOT_FOUND" | "RATE_LIMITED" | "UPSTREAM_ERROR" | "MISSING_API_KEY",
      string
    >;
    regionFallbackButton: string;
    regionFallbackLoading: string;
    boxedWarningsHeading: string;
    boxedWarningsSubtitle: string;
    boxedWarningCardBadge: string;
    pairwiseHeading: string;
    filters: {
      ariaLabel: string;
      all: string;
      direct: string;
      class: string;
      shared_risk: string;
      cross_sensitivity: string;
      emptyMessage: string;
      showAll: string;
    };
    pairSubtitleBr: string;
    pairSubtitleUs: (rxcuiA: string, rxcuiB: string) => string;
    badges: {
      directMention: string;
      classMention: string;
      therapeuticDuplication: string;
      sharedRisk: string;
      crossSensitivity: string;
      incompleteData: string;
      noMention: string;
      directTag: string;
      classTag: string;
      therapeuticDuplicationTag: string;
      sharedRiskTag: string;
      crossSensitivityTag: string;
    };
    sharedRiskCategories: Record<SharedRiskCategory, string>;
    sharedRiskNote: string;
    additionalSharedRisks: (count: number) => string;
    crossSensitivityNote: string;
    directMatchIn: string;
    directMatchLabelMentioning: string;
    classMatchLabelMentions: string;
    classMatchClassOf: (targetDrugName: string, matchedClass?: string) => string;
    sections: Record<LabelSectionKey, string>;
    showFullSection: string;
    collapseSection: string;
    additionalMentionsInSection: (count: number) => string;
    viewOfficialLabel: string;
    incompletePairBefore: string;
    incompletePairAfter: string;
    joinAnd: string;
    noMentionBefore: string;
    noMentionBetween: string;
    noMentionAfter: string;
    zeroMentionsSummaryTitle: string;
    zeroMentionsSummaryBody: string;
    sourcesHeading: string;
    tableHeaders: {
      medication: string;
      identifier: string;
      genericName: string;
      pharmClass: string;
      effectiveDate: string;
      officialLabel: string;
    };
    available: string;
    notFound: string;
    externalSourceLink: string;
  };
  disclaimer: {
    ariaLabel: string;
    noticeLabel: string;
    usBeforeOpenFda: string;
    usBetweenLinks: string;
    usAfterRxNorm: string;
    brBeforeAnvisa: string;
    brBetweenLinks: string;
    brAfterPrescri: string;
    openSourcePrefix: string;
    viewSourceLink: string;
  };
}

export const translations: Record<Region, TranslationDictionary> = {
  us: {
    lang: "en",
    header: {
      subtitle: "Official FDA drug label cross-reference",
      githubAriaLabel: "View source on GitHub",
    },
    regionToggle: {
      ariaLabel: "Drug labeling region",
      usTitle: "Switch to United States FDA labels (RxNorm & openFDA)",
      brTitle: "Switch to Brazilian ANVISA bulas (via Prescri API)",
    },
    hero: {
      title: "Drug interaction checker powered by official FDA labels",
      subtitle:
        "Add two or more active ingredients to cross-check mentions across official FDA drug interactions, warnings, contraindications, and boxed warnings.",
    },
    search: {
      label: "Add medication (active ingredient)",
      placeholder: "Type one drug at a time (e.g., Warfarin)...",
      limitPlaceholder: (max) => `Limit of ${max} medications reached`,
      minCharsHint: (min) => `Type at least ${min} characters to search`,
      searching: "Searching",
      addedBadge: "Added",
      apiErrorFallback: "Unable to query RxNorm right now.",
      networkError: "Connection error while fetching RxNorm suggestions.",
      emptyPrefix: "No active ingredients found in RxNorm for",
      emptySuffix: "Check the generic spelling (e.g.,",
      emptyExamples: ["Acetaminophen", "Metformin"],
      multiAddTitle: (count, names) => `Add all ${count} drugs: ${names}`,
      multiAddSubtitle: "Click or press Enter to look up and add each one",
      multiAddLoading: (count) => `Looking up ${count} drugs...`,
      multiAddNotFound: (terms) =>
        `Could not find: ${terms.map((term) => `"${term}"`).join(", ")}.`,
    },
    checker: {
      selectedMedications: "Selected medications",
      clearList: "Clear list",
      emptyList:
        "No medications added yet. Search above or try a one-click clinical example below.",
      removeDrugAriaLabel: (name) => `Remove ${name}`,
      tryExample: "Click to try:",
      checkButton: "Check interactions",
      checkingButton: "Checking labels...",
      minDrugsError: "Add at least 2 medications to check for interactions.",
      apiErrorFallback: "Unable to complete the check against openFDA labels.",
      networkError:
        "Network error while reaching the interaction check service. Please try again.",
      hydratingFromUrl: "Loading medications from shared link...",
      unmatchedUrlDrugsWarning: (terms) =>
        terms.length === 1
          ? `Could not match "${terms[0]}" from the shared link in RxNorm.`
          : `Could not match ${terms.map((term) => `"${term}"`).join(", ")} from the shared link in RxNorm.`,
      regionFallbackUnmatched: (names) =>
        `Couldn't automatically match ${names.join(", ")} — search manually above.`,
    },
    results: {
      ariaLabel: "Drug label cross-reference results",
      dossierTitle: "Cross-reference dossier",
      copyLink: "Copy link",
      linkCopied: "Link copied",
      exportPdf: "Export PDF",
      printSubtitle: "Generated via RxCross ·",
      dossierDescriptionBefore: "Direct and pharmacological class review across",
      dossierDescriptionAfter: "sections.",
      pairsAnalyzed: "Pairs analyzed",
      mentionsFound: "Mentions found",
      boxedWarnings: "Boxed warnings",
      rateLimitTitle: "openFDA rate limit reached",
      missingLabelsTitle: "Some FDA drug labels could not be retrieved",
      missingLabelFallback: "Label not found in the public openFDA catalog.",
      missingLabelReasons: {
        NOT_FOUND:
          "No structured FDA drug label was found in the public openFDA catalog.",
        RATE_LIMITED:
          "Temporary openFDA API rate limit reached. Try again shortly.",
        UPSTREAM_ERROR:
          "Unable to retrieve this FDA drug label from openFDA right now.",
        MISSING_API_KEY:
          "Required API credentials are not configured on the server.",
      },
      regionFallbackButton: "Check in BR (ANVISA) instead →",
      regionFallbackLoading: "Switching to BR (ANVISA)...",
      boxedWarningsHeading: "FDA Boxed Warnings",
      boxedWarningsSubtitle: "Highest-level safety notice on official label",
      boxedWarningCardBadge: "Boxed Warning — FDA",
      pairwiseHeading: "Pairwise label analysis",
      filters: {
        ariaLabel: "Filter pairs by match tier",
        all: "All",
        direct: "Direct",
        class: "Class",
        shared_risk: "Shared risk",
        cross_sensitivity: "Cross-sensitivity",
        emptyMessage: "No pairs match this filter.",
        showAll: "Show all",
      },
      pairSubtitleBr: "ANVISA official bula cross-reference",
      pairSubtitleUs: (rxcuiA, rxcuiB) =>
        `RxCUI ${rxcuiA || "—"} and ${rxcuiB || "—"}`,
      badges: {
        directMention: "Direct mention",
        classMention: "Class-level mention",
        therapeuticDuplication: "Therapeutic duplication",
        sharedRisk: "Shared additive risk",
        crossSensitivity: "Cross-sensitivity / history",
        incompleteData: "Incomplete openFDA data",
        noMention: "No mention found",
        directTag: "Direct",
        classTag: "Class",
        therapeuticDuplicationTag: "Therapeutic duplication",
        sharedRiskTag: "Shared additive risk",
        crossSensitivityTag: "Cross-sensitivity / history",
      },
      sharedRiskCategories: {
        pharmacodynamic: "Pharmacodynamic",
        pharmacokinetic: "Pharmacokinetic",
        organ_toxicity: "Organ toxicity",
      },
      sharedRiskNote:
        "Both labels independently reference this risk or metabolic pathway. Review the excerpts below for clinical context.",
      additionalSharedRisks: (count) =>
        count === 1
          ? "Additional shared risk (1)"
          : `Additional shared risks (${count})`,
      crossSensitivityNote:
        "Mentioned in contraindications/warnings as a possible allergy or prior reaction — not necessarily a co-administration interaction.",
      directMatchIn: "In",
      directMatchLabelMentioning: "label mentioning",
      classMatchLabelMentions: "label mentions",
      classMatchClassOf: (targetDrugName, matchedClass) =>
        `(class of ${targetDrugName}${matchedClass ? `: ${matchedClass}` : ""})`,
      sections: {
        drug_interactions: "Drug Interactions",
        contraindications: "Contraindications",
        warnings: "Warnings & Precautions",
        boxed_warning: "Boxed Warning",
        adverse_reactions: "Adverse Reactions",
      },
      showFullSection: "Show full section",
      collapseSection: "Collapse section",
      additionalMentionsInSection: (count) => `+${count} more in this section`,
      viewOfficialLabel: "View full FDA label on DailyMed ↗",
      incompletePairBefore:
        "Could not complete cross-checking for this pair because the FDA label for",
      incompletePairAfter: "is currently unavailable in openFDA.",
      joinAnd: " and ",
      noMentionBefore: "No mention was found between",
      noMentionBetween: "and",
      noMentionAfter:
        "in the queried label sections. Automated text matching can miss interactions (false negatives), so absence of findings does not guarantee the combination is safe — always confirm with a clinician or pharmacist.",
      zeroMentionsSummaryTitle: "0 mentions found in the queried label sections",
      zeroMentionsSummaryBody:
        "No cross-references were detected between the selected medications in the queried label sections. Automated text matching can miss interactions (false negatives), and the absence of findings does not guarantee a combination is safe — always confirm with a clinician or pharmacist.",
      sourcesHeading: "Official sources queried for this check",
      tableHeaders: {
        medication: "Ingredient (RxNorm)",
        identifier: "RxCUI",
        genericName: "openFDA generic name",
        pharmClass: "Pharmacologic class (EPC)",
        effectiveDate: "Label effective date",
        officialLabel: "Official Label",
      },
      available: "Available",
      notFound: "Not found",
      externalSourceLink: "DailyMed ↗",
    },
    disclaimer: {
      ariaLabel: "Educational use disclaimer",
      noticeLabel: "Educational notice:",
      usBeforeOpenFda: "Portfolio tool built on public",
      usBetweenLinks: "and",
      usAfterRxNorm:
        "data. Automated label-text matching may miss interactions, and the absence of alerts does not mean a combination is safe. Not a substitute for professional medical or pharmaceutical advice.",
      brBeforeAnvisa: "Portfolio tool built on official",
      brBetweenLinks: "bula data (via",
      brAfterPrescri:
        "). Automated label-text matching may miss interactions, and the absence of alerts does not mean a combination is safe. Not a substitute for professional medical or pharmaceutical advice.",
      openSourcePrefix: "Open-source project ·",
      viewSourceLink: "View source on GitHub ↗",
    },
  },
  br: {
    lang: "pt-BR",
    header: {
      subtitle: "Referência cruzada de bulas oficiais ANVISA",
      githubAriaLabel: "Ver código no GitHub",
    },
    regionToggle: {
      ariaLabel: "Região das bulas",
      usTitle: "Alternar para bulas da FDA dos EUA (RxNorm & openFDA)",
      brTitle: "Alternar para bulas da ANVISA (via Prescri API)",
    },
    hero: {
      title:
        "Verificador de interações medicamentosas com bulas oficiais da ANVISA",
      subtitle:
        "Adicione dois ou mais medicamentos ou princípios ativos brasileiros para cruzar menções em interações medicamentosas, advertências e contraindicações das bulas oficiais da ANVISA.",
    },
    search: {
      label: "Adicionar medicamento (princípio ativo ou nome ANVISA)",
      placeholder: "Digite um medicamento por vez (ex.: Dipirona)...",
      limitPlaceholder: (max) => `Limite de ${max} medicamentos atingido`,
      minCharsHint: (min) => `Digite pelo menos ${min} caracteres para buscar`,
      searching: "Buscando",
      addedBadge: "Adicionado",
      apiErrorFallback:
        "Não foi possível consultar a ANVISA (Prescri API) no momento.",
      networkError: "Erro de conexão ao buscar sugestões na ANVISA.",
      emptyPrefix: "Nenhum medicamento encontrado na ANVISA (Prescri API) para",
      emptySuffix: "Tente o nome genérico em português (ex.:",
      emptyExamples: ["Dipirona", "Ibuprofeno"],
      multiAddTitle: (count, names) =>
        `Adicionar os ${count} medicamentos: ${names}`,
      multiAddSubtitle:
        "Clique ou pressione Enter para buscar e adicionar cada um",
      multiAddLoading: (count) => `Buscando ${count} medicamentos...`,
      multiAddNotFound: (terms) =>
        `Não foi possível encontrar: ${terms.map((term) => `"${term}"`).join(", ")}.`,
    },
    checker: {
      selectedMedications: "Medicamentos selecionados",
      clearList: "Limpar lista",
      emptyList:
        "Nenhum medicamento adicionado ainda. Busque acima ou teste um exemplo clínico abaixo.",
      removeDrugAriaLabel: (name) => `Remover ${name}`,
      tryExample: "Clique para testar:",
      checkButton: "Verificar interações",
      checkingButton: "Verificando bulas...",
      minDrugsError:
        "Adicione pelo menos 2 medicamentos para verificar interações.",
      apiErrorFallback:
        "Não foi possível concluir a verificação nas bulas da ANVISA.",
      networkError:
        "Erro de rede ao acessar o serviço de verificação. Tente novamente.",
      hydratingFromUrl: "Carregando medicamentos do link compartilhado...",
      unmatchedUrlDrugsWarning: (terms) =>
        terms.length === 1
          ? `Não foi possível encontrar "${terms[0]}" do link compartilhado na ANVISA.`
          : `Não foi possível encontrar ${terms.map((term) => `"${term}"`).join(", ")} do link compartilhado na ANVISA.`,
      regionFallbackUnmatched: (names) =>
        `Não foi possível encontrar ${names.join(", ")} automaticamente — busque manualmente acima.`,
    },
    results: {
      ariaLabel: "Resultados da referência cruzada de bulas",
      dossierTitle: "Dossiê de referência cruzada",
      copyLink: "Copiar link",
      linkCopied: "Link copiado",
      exportPdf: "Exportar PDF",
      printSubtitle: "Gerado via RxCross ·",
      dossierDescriptionBefore:
        "Análise direta e por classe farmacológica nas seções de",
      dossierDescriptionAfter: ".",
      pairsAnalyzed: "Pares analisados",
      mentionsFound: "Menções encontradas",
      boxedWarnings: "Alertas em destaque",
      rateLimitTitle: "Limite de requisições da ANVISA (Prescri API) atingido",
      missingLabelsTitle: "Algumas bulas da ANVISA não puderam ser obtidas",
      missingLabelFallback:
        "Bula não encontrada no catálogo público da ANVISA (Prescri API).",
      missingLabelReasons: {
        NOT_FOUND:
          "Bula oficial não encontrada ou sem seções clínicas estruturadas na ANVISA (Prescri API).",
        RATE_LIMITED:
          "Limite temporário de requisições da API ANVISA (Prescri) atingido. Tente novamente em instantes.",
        UPSTREAM_ERROR:
          "Não foi possível consultar esta bula na ANVISA (Prescri API) no momento.",
        MISSING_API_KEY:
          "A consulta às bulas da ANVISA requer a configuração da chave da API no servidor.",
      },
      regionFallbackButton: "Verificar nos EUA (FDA) →",
      regionFallbackLoading: "Trocando para EUA (FDA)...",
      boxedWarningsHeading: "Alertas em Destaque — ANVISA",
      boxedWarningsSubtitle:
        "Aviso de segurança de nível mais alto na bula oficial",
      boxedWarningCardBadge: "Alerta em Destaque — ANVISA",
      pairwiseHeading: "Análise par a par das bulas",
      filters: {
        ariaLabel: "Filtrar pares por nível de menção",
        all: "Todos",
        direct: "Direta",
        class: "Classe",
        shared_risk: "Risco compartilhado",
        cross_sensitivity: "Sensibilidade cruzada",
        emptyMessage: "Nenhum par corresponde a este filtro.",
        showAll: "Mostrar todos",
      },
      pairSubtitleBr: "Referência cruzada em bula oficial ANVISA",
      pairSubtitleUs: (rxcuiA, rxcuiB) =>
        `RxCUI ${rxcuiA || "—"} e ${rxcuiB || "—"}`,
      badges: {
        directMention: "Menção direta",
        classMention: "Menção por classe",
        therapeuticDuplication: "Duplicidade terapêutica",
        sharedRisk: "Risco aditivo compartilhado",
        crossSensitivity: "Sensibilidade cruzada / histórico",
        incompleteData: "Dados incompletos da ANVISA",
        noMention: "Nenhuma menção encontrada",
        directTag: "Direta",
        classTag: "Classe",
        therapeuticDuplicationTag: "Duplicidade terapêutica",
        sharedRiskTag: "Risco aditivo compartilhado",
        crossSensitivityTag: "Sensibilidade cruzada / histórico",
      },
      sharedRiskCategories: {
        pharmacodynamic: "Farmacodinâmico",
        pharmacokinetic: "Farmacocinético",
        organ_toxicity: "Toxicidade orgânica",
      },
      sharedRiskNote:
        "Ambas as bulas mencionam independentemente este risco ou via metabólica. Revise os trechos abaixo para contexto clínico.",
      additionalSharedRisks: (count) =>
        count === 1
          ? "Risco compartilhado adicional (1)"
          : `Riscos compartilhados adicionais (${count})`,
      crossSensitivityNote:
        "Mencionado em contraindicações/advertências como possível alergia ou reação prévia — não necessariamente uma interação de uso simultâneo.",
      directMatchIn: "Na bula de",
      directMatchLabelMentioning: "menção a",
      classMatchLabelMentions: "menciona",
      classMatchClassOf: (targetDrugName, matchedClass) =>
        `(classe de ${targetDrugName}${matchedClass ? `: ${matchedClass}` : ""})`,
      sections: {
        drug_interactions: "Interações Medicamentosas",
        contraindications: "Contraindicações",
        warnings: "Advertências e Precauções",
        boxed_warning: "Alerta em Destaque",
        adverse_reactions: "Reações Adversas",
      },
      showFullSection: "Mostrar seção completa",
      collapseSection: "Ocultar seção",
      additionalMentionsInSection: (count) => `+${count} mais nesta seção`,
      viewOfficialLabel: "Ver bula oficial ↗",
      incompletePairBefore:
        "Não foi possível concluir a verificação cruzada deste par porque a bula da ANVISA para",
      incompletePairAfter: "não está disponível no momento na Prescri API.",
      joinAnd: " e ",
      noMentionBefore: "Nenhuma menção foi encontrada entre",
      noMentionBetween: "e",
      noMentionAfter:
        "nas seções consultadas das bulas. A busca automatizada de texto pode deixar passar interações (falsos negativos), portanto a ausência de achados não garante que a combinação seja segura — sempre confirme com um médico ou farmacêutico.",
      zeroMentionsSummaryTitle:
        "0 menções encontradas nas seções consultadas das bulas",
      zeroMentionsSummaryBody:
        "Nenhuma referência cruzada foi detectada entre os medicamentos selecionados nas seções consultadas das bulas. A busca automatizada de texto pode deixar passar interações (falsos negativos), e a ausência de achados não garante que a combinação seja segura — sempre confirme com um médico ou farmacêutico.",
      sourcesHeading: "Fontes oficiais consultadas nesta verificação",
      tableHeaders: {
        medication: "Medicamento (ANVISA)",
        identifier: "Slug",
        genericName: "Princípio ativo",
        pharmClass: "Classe farmacológica",
        effectiveDate: "Atualização da bula",
        officialLabel: "Bula oficial",
      },
      available: "Disponível",
      notFound: "Não encontrado",
      externalSourceLink: "Prescri ↗",
    },
    disclaimer: {
      ariaLabel: "Aviso de uso educacional",
      noticeLabel: "Aviso educacional:",
      usBeforeOpenFda: "Ferramenta de portfólio baseada em dados públicos da",
      usBetweenLinks: "e",
      usAfterRxNorm:
        ". A correspondência automatizada de texto nas bulas pode deixar passar interações, e a ausência de alertas não significa que uma combinação seja segura. Não substitui orientação médica ou farmacêutica profissional.",
      brBeforeAnvisa: "Ferramenta de portfólio baseada em dados oficiais da",
      brBetweenLinks: "em bula (via",
      brAfterPrescri:
        "). A correspondência automatizada de texto nas bulas pode deixar passar interações, e a ausência de alertas não significa que uma combinação seja segura. Não substitui orientação médica ou farmacêutica profissional.",
      openSourcePrefix: "Projeto open-source ·",
      viewSourceLink: "Ver código no GitHub ↗",
    },
  },
};

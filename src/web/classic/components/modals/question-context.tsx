import { useCallback, useEffect, useState } from "react";
import { Question } from "@/types/question";
import { Alert, Button, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader, Select, SelectItem } from "@heroui/react";
import { SoundOffIcon } from "@/classic/icons/SoundOffIcon";
import { SoundIcon } from "@/classic/icons/SoundIcon";
import { remark } from 'remark';
import html from 'remark-html';
import { TRANSLATION_LANGUAGES } from "@/components/practice/session-logic";
import { loadQuestionContext } from "@/utils/question-loader";

const targetLanguages = [
    { langCode: 'de', displayName: 'Deutsch', isoLangCode: 'de-DE' },
    { langCode: 'en', displayName: 'English', isoLangCode: 'en-US' },
    { langCode: 'tr', displayName: 'Türkçe', isoLangCode: 'tr-TR' },
    { langCode: 'ru', displayName: 'Русский', isoLangCode: 'ru-RU' },
    { langCode: 'fr', displayName: 'Français', isoLangCode: 'fr-FR' },
    { langCode: 'ar', displayName: 'العربية', isoLangCode: 'ar-AE' },
    { langCode: 'uk', displayName: 'Українська', isoLangCode: 'uk-UA' },
    { langCode: 'hi', displayName: 'हिन्दी', isoLangCode: 'hi-IN' }
];

export const QuestionContext = ({
    handleClose, isModelOpen, question, translation }:
    {
        isModelOpen: boolean
        handleClose: any,
        question: Question,
        translation: any
    }) => {

    const [doesSupportLanguage, setDoesSupportLanguage] = useState<boolean>(true);
    const [currentQuestionContext, setCurrentQuestionContext] = useState<string | null>(null);
    const [currentLanguage, setCurrentLanguage] = useState<string>("de");
    const [currentIsoLanguage, setCurrentIsoLanguage] = useState<string>("de-DE");
    const [isCapacitorNative, setIsCapacitorNative] = useState<boolean>(false);
    const [TextToSpeech, setTextToSpeech] = useState<any>(null);
    const [isSpeaking, setIsSpeaking] = useState<boolean>(false);

    const stopSpeak = useCallback(async () => {
        if (!isCapacitorNative || !TextToSpeech) return;
        setIsSpeaking(false);
        await TextToSpeech.stop();
    }, [isCapacitorNative, TextToSpeech]);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            await stopSpeak();
            const rawContext = await loadQuestionContext(question.num, currentLanguage);
            if (rawContext) {
                const processedContent = await remark()
                    .use(html)
                    .process(rawContext);
                const contentHtml = processedContent.toString();
                // A slower answer for a language picked earlier must not replace the current one.
                if (!cancelled) {
                    setCurrentQuestionContext(contentHtml);
                }
            } else if (!cancelled) {
                setCurrentQuestionContext(null);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [currentLanguage, question.num, stopSpeak]);

    useEffect(() => {
        (async () => {
            if (typeof window !== "undefined") {
                const { Capacitor } = await import("@capacitor/core");
                if (Capacitor.isNativePlatform()) {
                    setDoesSupportLanguage(true);
                    setIsCapacitorNative(true);
                    const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
                    setTextToSpeech(TextToSpeech);
                }
            }
        })();
    }, []);

    useEffect(() => {
        if (!isCapacitorNative || !currentLanguage) return;
        (async () => {
            const targetLang = targetLanguages.find(lang => lang.langCode === currentLanguage);
            if (targetLang) {
                setCurrentIsoLanguage(targetLang.isoLangCode);
                try {
                    const { languages } = await TextToSpeech.getSupportedLanguages().then((res: any) => res);
                    setDoesSupportLanguage(languages.includes(targetLang.isoLangCode));
                } catch (error) {
                    console.error("Error fetching supported languages:", error);
                    setDoesSupportLanguage(false);
                }
            }
        })();
    }, [currentLanguage, isCapacitorNative, TextToSpeech]);

    const speakText = async () => {
        if (!isCapacitorNative || !currentQuestionContext || !TextToSpeech) return;
        setIsSpeaking(true);
        await TextToSpeech.speak({
            text: currentQuestionContext,
            lang: currentIsoLanguage,
            rate: 1.0,
            pitch: 1.0,
            volume: 1.0,
            category: "ambient",
            queueStrategy: 1,
        });
    };

    const rtl = TRANSLATION_LANGUAGES.find((entry) => entry.code === currentLanguage)?.rtl ?? false;
    return (
        <Modal
            isOpen={isModelOpen}
            backdrop="transparent"
            isDismissable={true}
            hideCloseButton={false}
            onClose={handleClose}
        >
            <ModalContent>
                <ModalHeader className="text-foreground flex justify-between mt-4">
                    <Select
                        items={targetLanguages}
                        multiple={false}
                        selectedKeys={[currentLanguage]}
                        className="w-1/2"
                        onChange={(e) => setCurrentLanguage(e.target.value)}
                    >
                        {(lang) => <SelectItem key={lang.langCode} textValue={lang.displayName} className="text-foreground"><span lang={lang.langCode}>{lang.displayName}</span></SelectItem>}
                    </Select>
                    {doesSupportLanguage && isCapacitorNative && TextToSpeech && (
                        isSpeaking ?
                            <Button variant="light" isIconOnly aria-label={translation.stop_speaking ?? "Stop speaking"} startContent={<SoundOffIcon />} onPress={stopSpeak} />
                            : <Button variant="light" isIconOnly aria-label={translation.read_aloud ?? "Read aloud"} startContent={<SoundIcon />} onPress={speakText} />

                    )}
                </ModalHeader>
                <ModalBody>
                    <div lang={currentLanguage} dir={rtl ? "rtl" : "ltr"} className="text-foreground" dangerouslySetInnerHTML={{ __html: currentQuestionContext ?? "" }} />
                </ModalBody>
                <ModalFooter>
                    <Alert
                        description={translation.ai_warning_description}
                        title={translation.ai_warning_title}
                        color="warning"
                        variant="bordered"
                    />
                </ModalFooter>
            </ModalContent>
        </Modal>
    );
};
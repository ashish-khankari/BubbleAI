import React from "react";
import {useReducedMotion} from "react-native-reanimated";
import {usePaper} from "../../src/components/usePaper";
import { Tabs } from "expo-router";
import { useApp } from "../../src/context/AppContext";
import { FloatingDock } from "../../src/components/FloatingDock";
import { TaskEditorModal } from "../../src/components/TaskEditorModal";

export default function TabsLayout() {
  const c=usePaper();
  const reduced=useReducedMotion();
  const {
    t,
    settings,
    editingTask,
    openTaskEditor,
    saveTaskEdits,
    deleteTaskWithUndo,
  } = useApp();

  return (
    <>
      <Tabs
        tabBar={(props) => <FloatingDock {...props} />}
        screenOptions={{
          headerShown: false,
          sceneStyle:{backgroundColor:c.bg},
          animation:reduced?"none":"fade",
        }}
      >
        <Tabs.Screen name="index" options={{ title: t.tabTasks }} />
        <Tabs.Screen name="schedule" options={{ title: t.tabSchedule }} />
        <Tabs.Screen name="focus" options={{ title: t.tabFocus }} />
      </Tabs>

      <TaskEditorModal
        task={editingTask}
        timezone={settings.timezone}
        onClose={() => openTaskEditor(null)}
        onSave={saveTaskEdits}
        onDelete={deleteTaskWithUndo}
      />
    </>
  );
}

